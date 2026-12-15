from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from ioai.domain.problems.assessment import (
    Choice,
    CodeFunctionResponse,
    CodeTestCase,
    NumericResponse,
    QuizMultipleResponse,
    QuizSingleResponse,
    ResponseType,
    ScoringComponent,
    ScoringMethod,
    ScoringScheme,
    ShortAnswerResponse,
)
from ioai.domain.problems.content import (
    ContentBlock,
    ContentBlockKind,
    LearningObjective,
    LocalizedText,
    ProblemContent,
)
from ioai.domain.problems.errors import ProblemDomainError
from ioai.domain.problems.identity import ProblemId, RevisionId, StableSlug
from ioai.domain.problems.metadata import (
    CurriculumMetadata,
    ExpectedMinutes,
    NetworkPolicy,
    ResourceLimits,
)
from ioai.domain.problems.revision import (
    ProblemRevision,
    ValidationIssue,
    ValidationReport,
)
from ioai.domain.problems.workflow import EditorialStatus
from ioai.domain.vocabulary.availability import Release0AvailabilityPolicy
from ioai.domain.vocabulary.errors import VocabularyDomainError
from ioai.domain.vocabulary.values import VocabularyIdentity, VocabularyType

from .errors import ProblemApplicationError
from .payload import decode_revision_payload, encode_revision_payload
from .ports import DraftUnitOfWork

BUNDLE_SCHEMA_VERSION = "1.0"
MAX_IMPORT_PROBLEMS = 200


class InvalidBundleError(ProblemApplicationError):
    """Raised when the bundle envelope or batch size is invalid."""


class BundleImportValidationError(ProblemApplicationError):
    """Raised when a commit batch contains one or more unimportable items."""

    def __init__(self, result: ImportBundleResult) -> None:
        self.result = result
        super().__init__("one or more problems in the import batch contain errors")


class BundleItemStatus(StrEnum):
    READY = "READY"
    DRAFT_WITH_ISSUES = "DRAFT_WITH_ISSUES"
    ERROR = "ERROR"


@dataclass(frozen=True, slots=True)
class BundleItemError:
    code: str
    field_path: str
    message: str


@dataclass(frozen=True, slots=True)
class ImportItemAssessment:
    index: int
    title: dict[str, Any] | None
    slug: str | None
    task_type: str | None
    stage: str | None
    difficulty: str | None
    status: BundleItemStatus
    importable: bool
    errors: tuple[BundleItemError, ...]
    validation_errors: tuple[ValidationIssue, ...]
    validation_warnings: tuple[ValidationIssue, ...]
    preview: dict[str, Any]


@dataclass(frozen=True, slots=True)
class CreatedImportedDraft:
    index: int
    problem_id: str
    revision_id: str
    slug: str | None
    title: dict[str, Any] | None


@dataclass(frozen=True, slots=True)
class ImportBundleResult:
    schema_version: str
    dry_run: bool
    items: tuple[ImportItemAssessment, ...]
    created: tuple[CreatedImportedDraft, ...]


@dataclass(frozen=True, slots=True)
class ExportBundleResult:
    schema_version: str
    exported_at: datetime
    problems: tuple[dict[str, Any], ...]


class BuildImportTemplate:
    def __init__(
        self,
        *,
        policy: Release0AvailabilityPolicy,
        clock: Callable[[], datetime],
    ) -> None:
        self._policy = policy
        self._clock = clock

    def __call__(self) -> ExportBundleResult:
        samples = (
            _template_quiz_single(),
            _template_quiz_multiple(),
            _template_numeric(),
            _template_short_answer(),
            _template_code_function(),
        )
        encoded_items: list[dict[str, Any]] = []
        for revision in samples:
            report = revision.validate(self._policy)
            if not report.publication_eligible:
                raise RuntimeError(
                    f"template problem {revision.slug} failed validation: "
                    f"{report.errors}"
                )
            encoded = encode_revision_payload(
                revision.content,
                revision.metadata,
                revision.response,
                revision.scoring,
            )
            encoded_items.append(
                {
                    "slug": revision.slug.value if revision.slug else None,
                    "content": encoded["content"],
                    "metadata": encoded["metadata"],
                    "response": encoded["response"],
                    "scoring": encoded["scoring"],
                }
            )
        return ExportBundleResult(
            schema_version=BUNDLE_SCHEMA_VERSION,
            exported_at=self._clock(),
            problems=tuple(encoded_items),
        )


class ExportProblemBundle:
    def __init__(
        self,
        *,
        unit_of_work_factory: Callable[[], DraftUnitOfWork],
        clock: Callable[[], datetime],
    ) -> None:
        self._unit_of_work_factory = unit_of_work_factory
        self._clock = clock

    def __call__(
        self,
        *,
        problem_ids: Sequence[str] | None = None,
        search: str | None = None,
        status: EditorialStatus | None = None,
    ) -> ExportBundleResult:
        with self._unit_of_work_factory() as unit_of_work:
            if problem_ids is not None:
                target_ids = [ProblemId(pid) for pid in problem_ids]
            else:
                summaries = unit_of_work.drafts.list(search=search, status=status)
                seen: set[str] = set()
                target_ids = []
                for item in summaries:
                    if item.problem_id.value not in seen:
                        seen.add(item.problem_id.value)
                        target_ids.append(item.problem_id)
            revisions = unit_of_work.drafts.get_many_current(target_ids)

        problems: list[dict[str, Any]] = []
        for revision in revisions:
            encoded = encode_revision_payload(
                revision.content,
                revision.metadata,
                revision.response,
                revision.scoring,
            )
            problems.append(
                {
                    "slug": revision.slug.value if revision.slug else None,
                    "source_problem_id": revision.problem_id.value,
                    "source_editorial_status": revision.status.value,
                    "content": encoded["content"],
                    "metadata": encoded["metadata"],
                    "response": encoded["response"],
                    "scoring": encoded["scoring"],
                }
            )
        return ExportBundleResult(
            schema_version=BUNDLE_SCHEMA_VERSION,
            exported_at=self._clock(),
            problems=tuple(problems),
        )


class ImportProblemBundle:
    def __init__(
        self,
        *,
        unit_of_work_factory: Callable[[], DraftUnitOfWork],
        policy: Release0AvailabilityPolicy,
        known_vocabulary: frozenset[VocabularyIdentity],
        id_generator: Callable[[], str],
        clock: Callable[[], datetime],
    ) -> None:
        self._unit_of_work_factory = unit_of_work_factory
        self._policy = policy
        self._known_vocabulary = known_vocabulary
        self._id_generator = id_generator
        self._clock = clock

    def __call__(
        self,
        *,
        schema_version: str,
        dry_run: bool,
        problems: Sequence[dict[str, Any]],
    ) -> ImportBundleResult:
        if schema_version != BUNDLE_SCHEMA_VERSION:
            raise InvalidBundleError(
                f"Unsupported bundle schema_version '{schema_version}'. "
                f"Expected '{BUNDLE_SCHEMA_VERSION}'."
            )
        if not problems:
            raise InvalidBundleError("Import bundle must contain at least one problem.")
        if len(problems) > MAX_IMPORT_PROBLEMS:
            raise InvalidBundleError(
                f"Import bundle exceeds the maximum of {MAX_IMPORT_PROBLEMS} problems."
            )

        candidate_slugs = _collect_candidate_slugs(problems)
        with self._unit_of_work_factory() as unit_of_work:
            db_taken_slugs = unit_of_work.drafts.existing_slugs(candidate_slugs)

        assessments: list[ImportItemAssessment] = []
        decoded_items: list[tuple[int, ProblemRevision, ValidationReport | None]] = []
        seen_slugs: set[str] = set()

        for index, raw_item in enumerate(problems):
            assessment, revision, report = self._assess_item(
                index=index,
                raw_item=raw_item,
                seen_slugs=seen_slugs,
                db_taken_slugs=db_taken_slugs,
            )
            assessments.append(assessment)
            if revision is not None:
                decoded_items.append((index, revision, report))

        if dry_run:
            return ImportBundleResult(
                schema_version=BUNDLE_SCHEMA_VERSION,
                dry_run=True,
                items=tuple(assessments),
                created=(),
            )

        if any(not item.importable for item in assessments):
            raise BundleImportValidationError(
                ImportBundleResult(
                    schema_version=BUNDLE_SCHEMA_VERSION,
                    dry_run=False,
                    items=tuple(assessments),
                    created=(),
                )
            )

        now = self._clock()
        created_drafts: list[CreatedImportedDraft] = []
        with self._unit_of_work_factory() as unit_of_work:
            for index, revision, report in decoded_items:
                unit_of_work.drafts.create(revision, now)
                if report is not None:
                    unit_of_work.drafts.record_validation(report)
                title = (
                    {
                        "en": revision.content.title.en,
                        "vi": revision.content.title.vi,
                    }
                    if revision.content is not None
                    else None
                )
                created_drafts.append(
                    CreatedImportedDraft(
                        index=index,
                        problem_id=revision.problem_id.value,
                        revision_id=revision.revision_id.value,
                        slug=revision.slug.value if revision.slug else None,
                        title=title,
                    )
                )

        return ImportBundleResult(
            schema_version=BUNDLE_SCHEMA_VERSION,
            dry_run=False,
            items=tuple(assessments),
            created=tuple(created_drafts),
        )

    def _assess_item(
        self,
        *,
        index: int,
        raw_item: Any,
        seen_slugs: set[str],
        db_taken_slugs: frozenset[str],
    ) -> tuple[ImportItemAssessment, ProblemRevision | None, ValidationReport | None]:
        if not isinstance(raw_item, dict):
            return (
                ImportItemAssessment(
                    index=index,
                    title=None,
                    slug=None,
                    task_type=None,
                    stage=None,
                    difficulty=None,
                    status=BundleItemStatus.ERROR,
                    importable=False,
                    errors=(
                        BundleItemError(
                            code="INVALID_ITEM_OBJECT",
                            field_path="problems",
                            message="Each problem entry must be a JSON object.",
                        ),
                    ),
                    validation_errors=(),
                    validation_warnings=(),
                    preview={},
                ),
                None,
                None,
            )

        errors: list[BundleItemError] = []
        raw_slug = raw_item.get("slug")
        slug_obj: StableSlug | None = None
        slug_str: str | None = None
        if raw_slug is not None:
            if not isinstance(raw_slug, str):
                errors.append(
                    BundleItemError(
                        code="INVALID_SLUG",
                        field_path="slug",
                        message="Slug must be a string or null.",
                    )
                )
            else:
                cleaned_slug = raw_slug.strip()
                if cleaned_slug:
                    slug_str = cleaned_slug
                    try:
                        slug_obj = StableSlug(cleaned_slug)
                    except ProblemDomainError as error:
                        errors.append(
                            BundleItemError(
                                code="INVALID_SLUG",
                                field_path="slug",
                                message=str(error),
                            )
                        )
                    else:
                        if slug_obj.value in seen_slugs:
                            errors.append(
                                BundleItemError(
                                    code="DUPLICATE_SLUG_IN_BUNDLE",
                                    field_path="slug",
                                    message=(
                                        f"Slug '{slug_obj.value}' appears multiple "
                                        "times in this file."
                                    ),
                                )
                            )
                        elif slug_obj.value in db_taken_slugs:
                            errors.append(
                                BundleItemError(
                                    code="SLUG_ALREADY_EXISTS",
                                    field_path="slug",
                                    message=(
                                        f"Slug '{slug_obj.value}' is already used "
                                        "by an existing problem."
                                    ),
                                )
                            )
                        seen_slugs.add(slug_obj.value)

        payload_only: dict[str, object] = {
            "content": raw_item.get("content"),
            "metadata": raw_item.get("metadata"),
            "response": raw_item.get("response"),
            "scoring": raw_item.get("scoring"),
        }

        content = metadata = response = scoring = None
        try:
            content, metadata, response, scoring = decode_revision_payload(payload_only)
        except (
            ProblemDomainError,
            VocabularyDomainError,
            KeyError,
            TypeError,
            ValueError,
            IndexError,
        ) as error:
            errors.append(
                BundleItemError(
                    code="INVALID_PROBLEM_PAYLOAD",
                    field_path="problem",
                    message=str(error),
                )
            )

        if metadata is not None:
            errors.extend(_check_known_vocabulary(metadata, self._known_vocabulary))

        revision: ProblemRevision | None = None
        report: ValidationReport | None = None
        if not errors:
            revision = ProblemRevision(
                problem_id=ProblemId(self._id_generator()),
                revision_id=RevisionId(self._id_generator()),
                version=1,
                slug=slug_obj,
                status=EditorialStatus.DRAFT,
                content=content,
                metadata=metadata,
                response=response,
                scoring=scoring,
            )
            report = revision.validate(self._policy)

        if errors:
            item_status = BundleItemStatus.ERROR
            importable = False
        elif report is not None and (report.errors or report.warnings):
            item_status = BundleItemStatus.DRAFT_WITH_ISSUES
            importable = True
        else:
            item_status = BundleItemStatus.READY
            importable = True

        preview = {
            "slug": slug_str,
            "content": raw_item.get("content"),
            "metadata": raw_item.get("metadata"),
            "response": raw_item.get("response"),
            "scoring": raw_item.get("scoring"),
        }

        return (
            ImportItemAssessment(
                index=index,
                title=_extract_title(raw_item.get("content")),
                slug=slug_str,
                task_type=_extract_code(raw_item.get("metadata"), "task_type")
                or _extract_response_type(raw_item.get("response")),
                stage=_extract_code(raw_item.get("metadata"), "stage"),
                difficulty=_extract_code(raw_item.get("metadata"), "difficulty"),
                status=item_status,
                importable=importable,
                errors=tuple(errors),
                validation_errors=report.errors if report is not None else (),
                validation_warnings=report.warnings if report is not None else (),
                preview=preview,
            ),
            revision,
            report,
        )


def _collect_candidate_slugs(problems: Sequence[dict[str, Any]]) -> set[str]:
    slugs: set[str] = set()
    for item in problems:
        if isinstance(item, dict):
            raw_slug = item.get("slug")
            if isinstance(raw_slug, str) and raw_slug.strip():
                slugs.add(raw_slug.strip())
    return slugs


def _check_known_vocabulary(
    metadata: CurriculumMetadata, known: frozenset[VocabularyIdentity]
) -> list[BundleItemError]:
    errors: list[BundleItemError] = []
    checks: list[tuple[str, VocabularyIdentity]] = [
        ("metadata.stage", metadata.stage),
        ("metadata.difficulty", metadata.difficulty),
        ("metadata.primary_competency", metadata.primary_competency),
        ("metadata.task_type", metadata.task_type),
        ("metadata.resources.compute_tier", metadata.resources.compute_tier),
        ("metadata.resources.runtime_class", metadata.resources.runtime_class),
    ]
    for idx, item in enumerate(metadata.secondary_competencies):
        checks.append((f"metadata.secondary_competencies.{idx}", item))
    for idx, item in enumerate(metadata.topics):
        checks.append((f"metadata.topics.{idx}", item))
    for idx, item in enumerate(metadata.modalities):
        checks.append((f"metadata.modalities.{idx}", item))
    for idx, prereq in enumerate(metadata.prerequisites):
        if prereq.target_identity is not None:
            checks.append(
                (
                    f"metadata.prerequisites.{idx}.target_identity",
                    prereq.target_identity,
                )
            )

    for field_path, identity in checks:
        if identity not in known:
            errors.append(
                BundleItemError(
                    code="UNKNOWN_VOCABULARY_CODE",
                    field_path=field_path,
                    message=(
                        f"Vocabulary identity ({identity.vocabulary_type.value}, "
                        f"{identity.code}) is not active in vocab.md."
                    ),
                )
            )
    return errors


def _extract_title(content: Any) -> dict[str, Any] | None:
    if not isinstance(content, dict):
        return None
    title = content.get("title")
    return title if isinstance(title, dict) else None


def _extract_code(metadata: Any, field: str) -> str | None:
    if not isinstance(metadata, dict):
        return None
    value = metadata.get(field)
    if isinstance(value, list) and len(value) == 2 and isinstance(value[1], str):
        return value[1]
    return None


def _extract_response_type(response: Any) -> str | None:
    if not isinstance(response, dict):
        return None
    value = response.get("type")
    return value if isinstance(value, str) else None


def _base_metadata(task_type: str, expected_minutes: int = 10) -> CurriculumMetadata:
    return CurriculumMetadata(
        stage=VocabularyIdentity(VocabularyType("PATHWAY_STAGE"), "AI_1_FOUNDATIONS"),
        difficulty=VocabularyIdentity(VocabularyType("DIFFICULTY"), "EASY"),
        primary_competency=VocabularyIdentity(
            VocabularyType("COMPETENCY"), "EVAL_METRICS"
        ),
        secondary_competencies=(),
        task_type=VocabularyIdentity(VocabularyType("TASK_TYPE"), task_type),
        topics=(VocabularyIdentity(VocabularyType("TOPIC"), "EVAL_CONFUSION_MATRIX"),),
        prerequisites=(),
        modalities=(VocabularyIdentity(VocabularyType("DATA_MODALITY"), "NONE"),),
        expected_minutes=ExpectedMinutes(expected_minutes),
        resources=ResourceLimits(
            compute_tier=VocabularyIdentity(VocabularyType("COMPUTE_TIER"), "NONE"),
            runtime_class=VocabularyIdentity(
                VocabularyType("RUNTIME_CLASS"), "INSTANT"
            ),
            cpu_cores=0,
            ram_mb=0,
            gpu_count=0,
            gpu_vram_mb=0,
            storage_mb=0,
            runtime_seconds=0,
            network_policy=NetworkPolicy.DENIED,
        ),
    )


def _template_quiz_single() -> ProblemRevision:
    return ProblemRevision(
        problem_id=ProblemId("tpl-quiz-single"),
        revision_id=RevisionId("tpl-rev-1"),
        version=1,
        slug=StableSlug("template-quiz-single"),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=LocalizedText(
                en="Template: Single-Choice Confusion Matrix",
                vi="Mẫu: Trắc nghiệm một đáp án Ma trận nhầm lẫn",
            ),
            summary=LocalizedText(
                en="Identify true positives in a binary confusion matrix.",
                vi="Xác định true positive trong ma trận nhầm lẫn nhị phân.",
            ),
            objectives=(
                LearningObjective(
                    LocalizedText(
                        en="Calculate true positive count from a confusion matrix.",
                        vi="Tính số lượng true positive từ ma trận nhầm lẫn.",
                    )
                ),
            ),
            blocks=(
                ContentBlock(
                    ContentBlockKind.STATEMENT,
                    LocalizedText(
                        en="Which cell represents True Positives (TP)?",
                        vi="Ô nào biểu diễn True Positives (TP)?",
                    ),
                    1,
                ),
            ),
        ),
        metadata=_base_metadata("QUIZ_SINGLE", 5),
        response=QuizSingleResponse(
            choices=(
                Choice(
                    "a",
                    LocalizedText(
                        en="Actual Positive, Predicted Positive",
                        vi="Thực tế Dương, Dự đoán Dương",
                    ),
                ),
                Choice(
                    "b",
                    LocalizedText(
                        en="Actual Negative, Predicted Positive",
                        vi="Thực tế Âm, Dự đoán Dương",
                    ),
                ),
            ),
            correct_choice_id="a",
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.QUIZ_SINGLE,
            components=(ScoringComponent(ScoringMethod.EXACT_MATCH, Decimal("1.0")),),
        ),
    )


def _template_quiz_multiple() -> ProblemRevision:
    return ProblemRevision(
        problem_id=ProblemId("tpl-quiz-multiple"),
        revision_id=RevisionId("tpl-rev-2"),
        version=1,
        slug=StableSlug("template-quiz-multiple"),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=LocalizedText(
                en="Template: Multiple-Choice Classification Metrics",
                vi="Mẫu: Trắc nghiệm nhiều đáp án Độ đo phân loại",
            ),
            summary=LocalizedText(
                en="Select all metrics derived directly from TP, FP, FN, and TN.",
                vi="Chọn tất cả các độ đo tính trực tiếp từ TP, FP, FN và TN.",
            ),
            objectives=(
                LearningObjective(
                    LocalizedText(
                        en="Select valid threshold-based classification metrics.",
                        vi="Chọn các độ đo phân loại theo ngưỡng hợp lệ.",
                    )
                ),
            ),
            blocks=(
                ContentBlock(
                    ContentBlockKind.STATEMENT,
                    LocalizedText(
                        en="Which of the following are classification metrics?",
                        vi="Những độ đo nào sau đây là độ đo phân loại?",
                    ),
                    1,
                ),
            ),
        ),
        metadata=_base_metadata("QUIZ_MULTIPLE", 8),
        response=QuizMultipleResponse(
            choices=(
                Choice("a", LocalizedText(en="Precision", vi="Precision")),
                Choice("b", LocalizedText(en="Recall", vi="Recall")),
                Choice("c", LocalizedText(en="Mean Squared Error", vi="MSE")),
            ),
            correct_choice_ids=frozenset({"a", "b"}),
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.QUIZ_MULTIPLE,
            components=(ScoringComponent(ScoringMethod.EXACT_MATCH, Decimal("1.0")),),
        ),
    )


def _template_numeric() -> ProblemRevision:
    return ProblemRevision(
        problem_id=ProblemId("tpl-numeric"),
        revision_id=RevisionId("tpl-rev-3"),
        version=1,
        slug=StableSlug("template-numeric-answer"),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=LocalizedText(
                en="Template: Numeric Precision Calculation",
                vi="Mẫu: Tính giá trị số Precision",
            ),
            summary=LocalizedText(
                en="Compute precision given TP=40 and FP=10.",
                vi="Tính precision biết TP=40 và FP=10.",
            ),
            objectives=(
                LearningObjective(
                    LocalizedText(
                        en="Calculate precision from TP and FP counts.",
                        vi="Tính precision từ số lượng TP và FP.",
                    )
                ),
            ),
            blocks=(
                ContentBlock(
                    ContentBlockKind.STATEMENT,
                    LocalizedText(
                        en="Given TP = 40 and FP = 10, what is the precision?",
                        vi="Cho TP = 40 và FP = 10, giá trị precision bằng bao nhiêu?",
                    ),
                    1,
                ),
            ),
        ),
        metadata=_base_metadata("NUMERIC_ANSWER", 10),
        response=NumericResponse(
            expected=Decimal("0.8"),
            absolute_tolerance=Decimal("0.01"),
            unit="ratio",
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.NUMERIC_ANSWER,
            components=(ScoringComponent(ScoringMethod.EXACT_MATCH, Decimal("1.0")),),
        ),
    )


def _template_short_answer() -> ProblemRevision:
    return ProblemRevision(
        problem_id=ProblemId("tpl-short-answer"),
        revision_id=RevisionId("tpl-rev-4"),
        version=1,
        slug=StableSlug("template-short-answer"),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=LocalizedText(
                en="Template: Short Answer Recall Trade-off",
                vi="Mẫu: Trả lời ngắn Đánh đổi Recall",
            ),
            summary=LocalizedText(
                en="Explain when to prioritize recall over precision.",
                vi="Giải thích khi nào cần ưu tiên recall hơn precision.",
            ),
            objectives=(
                LearningObjective(
                    LocalizedText(
                        en="Explain why high recall matters in medical screening.",
                        vi=(
                            "Giải thích vì sao recall cao quan trọng "
                            "trong sàng lọc y tế."
                        ),
                    )
                ),
            ),
            blocks=(
                ContentBlock(
                    ContentBlockKind.STATEMENT,
                    LocalizedText(
                        en="Why is recall prioritized in cancer screening?",
                        vi="Vì sao cần ưu tiên recall trong sàng lọc ung thư?",
                    ),
                    1,
                ),
            ),
        ),
        metadata=_base_metadata("SHORT_ANSWER", 12),
        response=ShortAnswerResponse(
            reference_answer=LocalizedText(
                en=(
                    "Missing a positive case (false negative) is much costlier "
                    "than a false alarm."
                ),
                vi=(
                    "Bỏ sót ca bệnh (false negative) nguy hiểm hơn nhiều "
                    "so với báo động giả."
                ),
            ),
            accepted_keywords=("false negative", "missed positive"),
            rubric_guidance="Accept answers highlighting the cost of false negatives.",
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.SHORT_ANSWER,
            components=(ScoringComponent(ScoringMethod.EXACT_MATCH, Decimal("1.0")),),
        ),
    )


def _template_code_function() -> ProblemRevision:
    return ProblemRevision(
        problem_id=ProblemId("tpl-code-function"),
        revision_id=RevisionId("tpl-rev-5"),
        version=1,
        slug=StableSlug("template-code-function"),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=LocalizedText(
                en="Template: Implement Accuracy Function",
                vi="Mẫu: Cài đặt hàm tính Accuracy",
            ),
            summary=LocalizedText(
                en="Implement a Python function computing classification accuracy.",
                vi="Viết hàm Python tính độ chính xác phân loại.",
            ),
            objectives=(
                LearningObjective(
                    LocalizedText(
                        en="Implement accuracy from confusion matrix counts in Python.",
                        vi="Cài đặt hàm tính accuracy từ ma trận nhầm lẫn bằng Python.",
                    )
                ),
            ),
            blocks=(
                ContentBlock(
                    ContentBlockKind.STATEMENT,
                    LocalizedText(
                        en=(
                            "Implement `accuracy(tp, fp, tn, fn)` returning "
                            "`(tp + tn) / total`."
                        ),
                        vi=(
                            "Viết hàm `accuracy(tp, fp, tn, fn)` trả về "
                            "`(tp + tn) / total`."
                        ),
                    ),
                    1,
                ),
            ),
        ),
        metadata=CurriculumMetadata(
            stage=VocabularyIdentity(
                VocabularyType("PATHWAY_STAGE"), "AI_1_FOUNDATIONS"
            ),
            difficulty=VocabularyIdentity(VocabularyType("DIFFICULTY"), "EASY"),
            primary_competency=VocabularyIdentity(
                VocabularyType("COMPETENCY"), "EVAL_METRICS"
            ),
            secondary_competencies=(),
            task_type=VocabularyIdentity(VocabularyType("TASK_TYPE"), "CODE_FUNCTION"),
            topics=(
                VocabularyIdentity(VocabularyType("TOPIC"), "EVAL_CONFUSION_MATRIX"),
            ),
            prerequisites=(),
            modalities=(VocabularyIdentity(VocabularyType("DATA_MODALITY"), "NONE"),),
            expected_minutes=ExpectedMinutes(15),
            resources=ResourceLimits(
                compute_tier=VocabularyIdentity(
                    VocabularyType("COMPUTE_TIER"), "BROWSER"
                ),
                runtime_class=VocabularyIdentity(
                    VocabularyType("RUNTIME_CLASS"), "INSTANT"
                ),
                cpu_cores=1,
                ram_mb=256,
                gpu_count=0,
                gpu_vram_mb=0,
                storage_mb=64,
                runtime_seconds=5,
                network_policy=NetworkPolicy.DENIED,
            ),
        ),
        response=CodeFunctionResponse(
            language="PYTHON",
            signature="def accuracy(tp: int, fp: int, tn: int, fn: int) -> float:",
            starter_code=(
                "def accuracy(tp: int, fp: int, tn: int, fn: int) -> float:\n    pass\n"
            ),
            public_tests=(CodeTestCase("pub-1", "accuracy(40, 10, 40, 10)", "0.8"),),
            hidden_tests=(CodeTestCase("hid-1", "accuracy(10, 0, 10, 0)", "1.0"),),
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.CODE_FUNCTION,
            components=(ScoringComponent(ScoringMethod.UNIT_TESTS, Decimal("1.0")),),
        ),
    )

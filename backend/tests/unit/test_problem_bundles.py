from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import datetime, timezone

import pytest

from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.problems.bundles import (
    BUNDLE_SCHEMA_VERSION,
    MAX_IMPORT_PROBLEMS,
    BuildImportTemplate,
    BundleImportValidationError,
    BundleItemStatus,
    ExportProblemBundle,
    ImportProblemBundle,
    InvalidBundleError,
)
from ioai.application.problems.ports import DraftSummary
from ioai.domain.problems.identity import ProblemId, RevisionId, StableSlug
from ioai.domain.problems.revision import ProblemRevision, ValidationReport
from ioai.domain.problems.workflow import EditorialStatus
from ioai.domain.vocabulary.availability import Release0AvailabilityPolicy
from ioai.domain.vocabulary.values import VocabularyIdentity

NOW = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)


class FakeDraftRepository:
    def __init__(self, initial: Sequence[ProblemRevision] = ()) -> None:
        self.revisions: dict[str, ProblemRevision] = {
            rev.revision_id.value: rev for rev in initial
        }
        self.by_problem: dict[str, ProblemRevision] = {
            rev.problem_id.value: rev for rev in initial
        }
        self.validations: dict[str, ValidationReport] = {}
        self.taken_slugs: set[str] = {
            rev.slug.value for rev in initial if rev.slug is not None
        }
        self.create_calls = 0

    def create(self, revision: ProblemRevision, created_at: datetime) -> None:
        del created_at
        self.create_calls += 1
        self.revisions[revision.revision_id.value] = revision
        self.by_problem[revision.problem_id.value] = revision
        if revision.slug is not None:
            self.taken_slugs.add(revision.slug.value)

    def get(self, revision_id: RevisionId) -> ProblemRevision:
        return self.revisions[revision_id.value]

    def get_current(self, problem_id: ProblemId) -> ProblemRevision:
        return self.by_problem[problem_id.value]

    def list(
        self, *, search: str | None = None, status: EditorialStatus | None = None
    ) -> tuple[DraftSummary, ...]:
        del search
        items = []
        for rev in self.by_problem.values():
            if status is not None and rev.status != status:
                continue
            items.append(
                DraftSummary(
                    problem_id=rev.problem_id,
                    revision_id=rev.revision_id,
                    version=rev.version,
                    status=rev.status,
                    last_saved_at=NOW,
                    slug=rev.slug.value if rev.slug else None,
                )
            )
        return tuple(items)

    def save(
        self, revision: ProblemRevision, expected_version: int, saved_at: datetime
    ) -> ProblemRevision:
        raise NotImplementedError

    def record_validation(self, report: ValidationReport) -> None:
        self.validations[report.revision_id.value] = report

    def existing_slugs(self, slugs: Collection[str]) -> frozenset[str]:
        return frozenset(slug for slug in slugs if slug in self.taken_slugs)

    def get_many_current(
        self, problem_ids: Sequence[ProblemId]
    ) -> tuple[ProblemRevision, ...]:
        return tuple(
            self.by_problem[pid.value]
            for pid in problem_ids
            if pid.value in self.by_problem
        )


class FakeUnitOfWork:
    def __init__(self, drafts: FakeDraftRepository) -> None:
        self.drafts = drafts
        self.committed = False
        self.rolled_back = False

    def __enter__(self) -> FakeUnitOfWork:
        return self

    def __exit__(self, exc_type, exc, traceback) -> None:
        if exc_type is None:
            self.committed = True
        else:
            self.rolled_back = True


def _known_vocabulary() -> frozenset[VocabularyIdentity]:
    return frozenset(
        record.identity
        for record in load_generated_vocabulary()
        if record.status.value == "ACTIVE"
    )


def _id_seq(prefix: str = "id"):
    counter = 0

    def next_id() -> str:
        nonlocal counter
        counter += 1
        return f"{prefix}-{counter}"

    return next_id


def test_build_import_template_covers_all_five_types_and_passes_dry_run() -> None:
    repo = FakeDraftRepository()
    template = BuildImportTemplate(
        policy=Release0AvailabilityPolicy(),
        clock=lambda: NOW,
    )()

    assert template.schema_version == BUNDLE_SCHEMA_VERSION
    assert len(template.problems) == 5
    task_types = [item["metadata"]["task_type"][1] for item in template.problems]
    assert set(task_types) == {
        "QUIZ_SINGLE",
        "QUIZ_MULTIPLE",
        "NUMERIC_ANSWER",
        "SHORT_ANSWER",
        "CODE_FUNCTION",
    }

    importer = ImportProblemBundle(
        unit_of_work_factory=lambda: FakeUnitOfWork(repo),
        policy=Release0AvailabilityPolicy(),
        known_vocabulary=_known_vocabulary(),
        id_generator=_id_seq(),
        clock=lambda: NOW,
    )
    dry = importer(
        schema_version=BUNDLE_SCHEMA_VERSION,
        dry_run=True,
        problems=list(template.problems),
    )
    assert repo.create_calls == 0
    assert all(item.status is BundleItemStatus.READY for item in dry.items)
    assert all(item.importable for item in dry.items)


def test_dry_run_classifies_ready_warnings_and_errors() -> None:
    template = BuildImportTemplate(
        policy=Release0AvailabilityPolicy(),
        clock=lambda: NOW,
    )()
    existing_item = dict(template.problems[0])
    existing_rev = ProblemRevision(
        problem_id=ProblemId("existing-prob"),
        revision_id=RevisionId("existing-rev"),
        version=1,
        slug=StableSlug("taken-slug"),
        status=EditorialStatus.PUBLISHED,
        content=None,
        metadata=None,
        response=None,
        scoring=None,
    )
    repo = FakeDraftRepository([existing_rev])

    ready_item = dict(template.problems[0])

    pending_vi_item = dict(template.problems[1])
    pending_vi_content = dict(pending_vi_item["content"])
    pending_vi_title = dict(pending_vi_content["title"])
    pending_vi_title["vi"] = ""
    pending_vi_title["vi_state"] = "PENDING"
    pending_vi_content["title"] = pending_vi_title
    pending_vi_item["content"] = pending_vi_content

    bad_scoring_item = dict(template.problems[2])
    bad_scoring_item["scoring"] = {
        **bad_scoring_item["scoring"],
        "components": [
            {"method": "EXACT_MATCH", "weight": "0.8", "configuration": None}
        ],
    }

    bad_vocab_item = dict(template.problems[3])
    bad_vocab_item["metadata"] = {
        **bad_vocab_item["metadata"],
        "topics": [["TOPIC", "NON_EXISTENT_TOPIC_XYZ"]],
    }

    dup_slug_item = dict(template.problems[4])
    dup_slug_item["slug"] = ready_item["slug"]

    db_slug_item = dict(existing_item)
    db_slug_item["slug"] = "taken-slug"

    importer = ImportProblemBundle(
        unit_of_work_factory=lambda: FakeUnitOfWork(repo),
        policy=Release0AvailabilityPolicy(),
        known_vocabulary=_known_vocabulary(),
        id_generator=_id_seq(),
        clock=lambda: NOW,
    )
    result = importer(
        schema_version=BUNDLE_SCHEMA_VERSION,
        dry_run=True,
        problems=[
            ready_item,
            pending_vi_item,
            bad_scoring_item,
            bad_vocab_item,
            dup_slug_item,
            db_slug_item,
        ],
    )

    assert repo.create_calls == 0
    statuses = [item.status for item in result.items]
    assert statuses == [
        BundleItemStatus.READY,
        BundleItemStatus.DRAFT_WITH_ISSUES,
        BundleItemStatus.ERROR,
        BundleItemStatus.ERROR,
        BundleItemStatus.ERROR,
        BundleItemStatus.ERROR,
    ]
    assert [item.importable for item in result.items] == [
        True,
        True,
        False,
        False,
        False,
        False,
    ]
    assert any(err.code == "UNKNOWN_VOCABULARY_CODE" for err in result.items[3].errors)
    assert any(err.code == "DUPLICATE_SLUG_IN_BUNDLE" for err in result.items[4].errors)
    assert any(err.code == "SLUG_ALREADY_EXISTS" for err in result.items[5].errors)


def test_commit_creates_fresh_drafts_atomically_and_rejects_unimportable_batch() -> (
    None
):
    template = BuildImportTemplate(
        policy=Release0AvailabilityPolicy(),
        clock=lambda: NOW,
    )()
    repo = FakeDraftRepository()
    importer = ImportProblemBundle(
        unit_of_work_factory=lambda: FakeUnitOfWork(repo),
        policy=Release0AvailabilityPolicy(),
        known_vocabulary=_known_vocabulary(),
        id_generator=_id_seq("imp"),
        clock=lambda: NOW,
    )

    bad_item = dict(template.problems[0])
    bad_item["scoring"] = {
        **bad_item["scoring"],
        "components": [
            {"method": "EXACT_MATCH", "weight": "0.5", "configuration": None}
        ],
    }
    with pytest.raises(BundleImportValidationError):
        importer(
            schema_version=BUNDLE_SCHEMA_VERSION,
            dry_run=False,
            problems=[dict(template.problems[1]), bad_item],
        )
    assert repo.create_calls == 0

    item_with_source = {
        **dict(template.problems[0]),
        "source_problem_id": "old-prob-999",
        "source_editorial_status": "PUBLISHED",
    }
    result = importer(
        schema_version=BUNDLE_SCHEMA_VERSION,
        dry_run=False,
        problems=[item_with_source, dict(template.problems[2])],
    )
    assert len(result.created) == 2
    assert repo.create_calls == 2
    for created in result.created:
        assert created.problem_id != "old-prob-999"
        stored = repo.get_current(ProblemId(created.problem_id))
        assert stored.status is EditorialStatus.DRAFT
        assert stored.version == 1
        assert created.revision_id in repo.validations


def test_export_and_import_round_trip_and_limits() -> None:
    template = BuildImportTemplate(
        policy=Release0AvailabilityPolicy(),
        clock=lambda: NOW,
    )()
    repo = FakeDraftRepository()
    importer = ImportProblemBundle(
        unit_of_work_factory=lambda: FakeUnitOfWork(repo),
        policy=Release0AvailabilityPolicy(),
        known_vocabulary=_known_vocabulary(),
        id_generator=_id_seq("rt"),
        clock=lambda: NOW,
    )
    created = importer(
        schema_version=BUNDLE_SCHEMA_VERSION,
        dry_run=False,
        problems=list(template.problems),
    )

    exporter = ExportProblemBundle(
        unit_of_work_factory=lambda: FakeUnitOfWork(repo),
        clock=lambda: NOW,
    )
    exported = exporter(problem_ids=[item.problem_id for item in created.created])
    assert len(exported.problems) == 5
    for idx, exported_item in enumerate(exported.problems):
        assert exported_item["slug"] == template.problems[idx]["slug"]
        assert exported_item["content"] == template.problems[idx]["content"]
        assert exported_item["metadata"] == template.problems[idx]["metadata"]
        assert exported_item["response"] == template.problems[idx]["response"]
        assert exported_item["scoring"] == template.problems[idx]["scoring"]

    with pytest.raises(InvalidBundleError):
        importer(
            schema_version="9.9", dry_run=True, problems=[dict(template.problems[0])]
        )

    with pytest.raises(InvalidBundleError):
        importer(
            schema_version=BUNDLE_SCHEMA_VERSION,
            dry_run=True,
            problems=[dict(template.problems[0])] * (MAX_IMPORT_PROBLEMS + 1),
        )

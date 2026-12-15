from __future__ import annotations

import json
from collections import Counter
from collections.abc import Collection, Sequence
from datetime import datetime, timezone
from pathlib import Path

from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.problems.bundles import (
    BUNDLE_SCHEMA_VERSION,
    BundleItemStatus,
    ImportProblemBundle,
)
from ioai.application.problems.payload import decode_revision_payload
from ioai.application.problems.ports import DraftSummary
from ioai.domain.problems.content import ContentBlockKind
from ioai.domain.problems.identity import ProblemId, RevisionId, StableSlug
from ioai.domain.problems.metadata import (
    PrerequisiteRelationship,
    PrerequisiteTargetType,
)
from ioai.domain.problems.revision import ProblemRevision, ValidationReport
from ioai.domain.problems.workflow import EditorialStatus
from ioai.domain.vocabulary.availability import Release0AvailabilityPolicy
from ioai.domain.vocabulary.values import VocabularyIdentity

REPO_ROOT = Path(__file__).resolve().parents[3]
PILOT_BUNDLE_PATH = REPO_ROOT / "backend" / "data" / "pilot_ai_foundations_v1.json"
NOW = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)


class _FakeDraftRepository:
    def __init__(self) -> None:
        self.revisions: dict[str, ProblemRevision] = {}
        self.by_problem: dict[str, ProblemRevision] = {}
        self.validations: dict[str, ValidationReport] = {}
        self.taken_slugs: set[str] = set()

    def create(self, revision: ProblemRevision, created_at: datetime) -> None:
        del created_at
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
        del search, status
        return ()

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


class _FakeUnitOfWork:
    def __init__(self, drafts: _FakeDraftRepository) -> None:
        self.drafts = drafts

    def __enter__(self) -> _FakeUnitOfWork:
        return self

    def __exit__(self, exc_type, exc, traceback) -> None:
        del exc_type, exc, traceback


def _load_bundle() -> dict[str, object]:
    assert PILOT_BUNDLE_PATH.exists(), f"Missing pilot bundle at {PILOT_BUNDLE_PATH}"
    return json.loads(PILOT_BUNDLE_PATH.read_text(encoding="utf-8"))


def test_pilot_bundle_structure_and_distributions() -> None:
    bundle = _load_bundle()
    assert bundle["schema_version"] == BUNDLE_SCHEMA_VERSION
    problems = bundle["problems"]
    assert isinstance(problems, list)
    assert len(problems) == 30

    slugs: list[str] = []
    stages: Counter[str] = Counter()
    competencies: Counter[str] = Counter()
    task_types: Counter[str] = Counter()
    difficulties: Counter[str] = Counter()
    scoring_methods: Counter[str] = Counter()

    for raw in problems:
        slug = StableSlug(raw["slug"]).value
        slugs.append(slug)
        content, metadata, response, scoring = decode_revision_payload(raw)
        assert content is not None
        assert metadata is not None
        assert response is not None
        assert scoring is not None

        stages[metadata.stage.code] += 1
        competencies[metadata.primary_competency.code] += 1
        task_types[metadata.task_type.code] += 1
        difficulties[metadata.difficulty.code] += 1
        for component in scoring.components:
            scoring_methods[component.method.value] += 1

    assert len(set(slugs)) == 30
    assert stages == Counter({"AI_1_FOUNDATIONS": 30})
    assert len(competencies) == 10
    assert all(count == 3 for count in competencies.values())
    assert task_types == Counter(
        {
            "QUIZ_SINGLE": 11,
            "QUIZ_MULTIPLE": 6,
            "NUMERIC_ANSWER": 7,
            "SHORT_ANSWER": 3,
            "CODE_FUNCTION": 3,
        }
    )
    assert difficulties == Counter(
        {
            "INTRODUCTORY": 8,
            "EASY": 11,
            "MEDIUM": 9,
            "HARD": 2,
        }
    )
    assert scoring_methods == Counter({"EXACT_MATCH": 24, "RUBRIC_HUMAN": 6})


def test_pilot_bundle_validates_vocabulary_translations_and_dag() -> None:
    bundle = _load_bundle()
    problems = bundle["problems"]
    assert isinstance(problems, list)

    vocab_records = load_generated_vocabulary()
    active_vocab = frozenset(
        record.identity for record in vocab_records if record.status.value == "ACTIVE"
    )
    topic_parents = {
        record.parent.code
        for record in vocab_records
        if record.identity.vocabulary_type.value == "TOPIC"
        and record.parent is not None
    }
    leaf_topics = {
        record.identity.code
        for record in vocab_records
        if record.identity.vocabulary_type.value == "TOPIC"
        and record.parent is not None
        and record.identity.code not in topic_parents
    }

    policy = Release0AvailabilityPolicy()
    all_slugs = {item["slug"] for item in problems}
    dag: dict[str, list[str]] = {slug: [] for slug in all_slugs}

    for index, raw in enumerate(problems):
        slug = StableSlug(raw["slug"])
        content, metadata, response, scoring = decode_revision_payload(raw)
        assert content is not None
        assert metadata is not None
        assert response is not None
        assert scoring is not None

        revision = ProblemRevision(
            problem_id=ProblemId(f"pilot-check-{index}"),
            revision_id=RevisionId(f"pilot-check-rev-{index}"),
            version=1,
            slug=slug,
            status=EditorialStatus.DRAFT,
            content=content,
            metadata=metadata,
            response=response,
            scoring=scoring,
        )
        report = revision.validate(policy)
        assert report.publication_eligible is True, f"{slug.value}: {report.errors}"
        assert report.errors == (), f"{slug.value}: {report.errors}"
        assert report.warnings == (), f"{slug.value}: {report.warnings}"

        identities: list[VocabularyIdentity] = [
            metadata.stage,
            metadata.difficulty,
            metadata.primary_competency,
            *metadata.secondary_competencies,
            metadata.task_type,
            *metadata.topics,
            *metadata.modalities,
            metadata.resources.compute_tier,
            metadata.resources.runtime_class,
        ]
        for prereq in metadata.prerequisites:
            if prereq.target_identity is not None:
                identities.append(prereq.target_identity)
            if prereq.target_type is PrerequisiteTargetType.TASK:
                assert prereq.target_id in all_slugs, (
                    f"{slug.value} references unknown prerequisite {prereq.target_id}"
                )
                if prereq.relationship is PrerequisiteRelationship.REQUIRED:
                    dag[slug.value].append(prereq.target_id)

        for identity in identities:
            assert identity in active_vocab, (
                f"{slug.value}: inactive/unknown {identity}"
            )

        for topic in metadata.topics:
            assert topic.code in leaf_topics, (
                f"{slug.value}: topic {topic.code} is not a leaf topic"
            )

        kinds = {block.kind for block in content.blocks}
        assert ContentBlockKind.STATEMENT in kinds
        assert ContentBlockKind.HINT in kinds
        assert ContentBlockKind.EXPLANATION in kinds

    # Verify REQUIRED TASK prerequisite graph is acyclic (DAG)
    visiting: set[str] = set()
    visited: set[str] = set()

    def _has_cycle(node: str) -> bool:
        if node in visiting:
            return True
        if node in visited:
            return False
        visiting.add(node)
        for dep in dag[node]:
            if _has_cycle(dep):
                return True
        visiting.remove(node)
        visited.add(node)
        return False

    assert not any(_has_cycle(node) for node in dag)


def test_pilot_bundle_imports_cleanly_via_use_case() -> None:
    bundle = _load_bundle()
    problems = bundle["problems"]
    assert isinstance(problems, list)

    drafts = _FakeDraftRepository()
    active_vocab = frozenset(
        record.identity
        for record in load_generated_vocabulary()
        if record.status.value == "ACTIVE"
    )
    counter = 0

    def _next_id() -> str:
        nonlocal counter
        counter += 1
        return f"pilot-id-{counter}"

    use_case = ImportProblemBundle(
        unit_of_work_factory=lambda: _FakeUnitOfWork(drafts),
        policy=Release0AvailabilityPolicy(),
        known_vocabulary=active_vocab,
        id_generator=_next_id,
        clock=lambda: NOW,
    )

    dry_result = use_case(
        schema_version=str(bundle["schema_version"]),
        dry_run=True,
        problems=problems,
    )
    assert len(dry_result.items) == 30
    bad_items = [
        (item.index, item.slug, item.status, item.errors, item.validation_errors)
        for item in dry_result.items
        if not (item.status is BundleItemStatus.READY and item.importable)
    ]
    assert not bad_items, f"Non-ready items: {bad_items}"

    commit_result = use_case(
        schema_version=str(bundle["schema_version"]),
        dry_run=False,
        problems=problems,
    )
    assert len(commit_result.created) == 30
    assert len(drafts.taken_slugs) == 30

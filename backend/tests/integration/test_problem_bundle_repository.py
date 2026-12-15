from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from tests.integration.database_environment import require_test_database_url

from ioai.adapters.database.problem_model import ProblemModel, ProblemRevisionModel
from ioai.adapters.database.problem_repository import SqlAlchemyDraftUnitOfWork
from ioai.adapters.database.vocabulary_repository import SqlAlchemyVocabularyUnitOfWork
from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.problems.publication import PublishedSnapshot
from ioai.application.vocabulary.synchronize import SynchronizeVocabulary
from ioai.domain.problems.assessment import (
    Choice,
    QuizSingleResponse,
    ResponseType,
    ScoringComponent,
    ScoringMethod,
    ScoringScheme,
)
from ioai.domain.problems.content import (
    ContentBlock,
    ContentBlockKind,
    LearningObjective,
    LocalizedText,
    ProblemContent,
)
from ioai.domain.problems.identity import ProblemId, RevisionId, StableSlug
from ioai.domain.problems.metadata import (
    CurriculumMetadata,
    ExpectedMinutes,
    NetworkPolicy,
    ResourceLimits,
)
from ioai.domain.problems.revision import ProblemRevision
from ioai.domain.problems.workflow import (
    ActorContext,
    EditorialStatus,
    transition_for_publication,
    transition_for_review,
)
from ioai.domain.vocabulary.availability import Release0AvailabilityPolicy
from ioai.domain.vocabulary.values import VocabularyIdentity, VocabularyType

DATABASE_URL = require_test_database_url()
NOW = datetime(2026, 8, 9, 8, 0, tzinfo=timezone.utc)


@pytest.fixture
def session_factory():
    engine = create_engine(DATABASE_URL)
    try:
        with engine.connect():
            pass
    except Exception as error:
        pytest.skip(f"PostgreSQL is unavailable: {error}")
    config = Config("backend/alembic.ini")
    config.set_main_option("sqlalchemy.url", DATABASE_URL)
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    SynchronizeVocabulary(lambda: SqlAlchemyVocabularyUnitOfWork(factory))(
        load_generated_vocabulary()
    )
    yield factory
    command.downgrade(config, "base")
    engine.dispose()


def _build_revision(problem_id: str, revision_id: str, slug: str) -> ProblemRevision:
    bilingual = LocalizedText(en=f"Title {slug}", vi=f"Tiêu đề {slug}")
    return ProblemRevision(
        problem_id=ProblemId(problem_id),
        revision_id=RevisionId(revision_id),
        version=1,
        slug=StableSlug(slug),
        status=EditorialStatus.DRAFT,
        content=ProblemContent(
            title=bilingual,
            summary=bilingual,
            objectives=(
                LearningObjective(
                    LocalizedText(en="Explain metrics.", vi="Giải thích độ đo.")
                ),
            ),
            blocks=(ContentBlock(ContentBlockKind.STATEMENT, bilingual, 1),),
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
            task_type=VocabularyIdentity(VocabularyType("TASK_TYPE"), "QUIZ_SINGLE"),
            topics=(
                VocabularyIdentity(VocabularyType("TOPIC"), "EVAL_CONFUSION_MATRIX"),
            ),
            prerequisites=(),
            modalities=(VocabularyIdentity(VocabularyType("DATA_MODALITY"), "NONE"),),
            expected_minutes=ExpectedMinutes(10),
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
        ),
        response=QuizSingleResponse(
            choices=(
                Choice("a", LocalizedText(en="Yes", vi="Có")),
                Choice("b", LocalizedText(en="No", vi="Không")),
            ),
            correct_choice_id="a",
        ),
        scoring=ScoringScheme(
            response_type=ResponseType.QUIZ_SINGLE,
            components=(ScoringComponent(ScoringMethod.EXACT_MATCH, Decimal("1.0")),),
        ),
    )


def test_existing_slugs_checks_drafts_and_published_snapshots(session_factory) -> None:
    uow_factory = lambda: SqlAlchemyDraftUnitOfWork(session_factory)  # noqa: E731
    draft_rev = _build_revision("prob-draft-1", "rev-draft-1", "draft-slug")
    pub_rev = _build_revision("prob-pub-1", "rev-pub-1", "pub-slug")

    with uow_factory() as uow:
        uow.drafts.create(draft_rev, NOW)
        uow.drafts.create(pub_rev, NOW)

    # Publish pub_rev so it also has a PublishedSnapshot
    with uow_factory() as uow:
        in_review = uow.editorial.transition(
            transition_for_review(
                revision_id=pub_rev.revision_id,
                source=EditorialStatus.DRAFT,
                target=EditorialStatus.IN_REVIEW,
                note="submit",
                actor=ActorContext("author"),
                occurred_at=NOW,
                operation_id="op-1",
            ),
            expected_version=1,
            transition_id="t-1",
        )
        approved = uow.editorial.transition(
            transition_for_review(
                revision_id=in_review.revision_id,
                source=EditorialStatus.IN_REVIEW,
                target=EditorialStatus.APPROVED,
                note="approve",
                actor=ActorContext("reviewer"),
                occurred_at=NOW,
                operation_id="op-2",
            ),
            expected_version=in_review.version,
            transition_id="t-2",
        )
        uow.publication.publish(
            snapshot=PublishedSnapshot(
                snapshot_id="snap-1",
                problem_id=approved.problem_id,
                revision_id=approved.revision_id,
                slug=StableSlug("pub-slug"),
                published_at=NOW,
                public_payload={
                    "title": {"en": "Title pub-slug", "vi": "Tiêu đề pub-slug"}
                },
            ),
            transition=transition_for_publication(
                revision_id=approved.revision_id,
                source=EditorialStatus.APPROVED,
                note="publish",
                actor=ActorContext("reviewer"),
                occurred_at=NOW,
                operation_id="op-3",
            ),
            expected_version=approved.version,
            transition_id="t-3",
            idempotency_key="pub-1",
            request_digest="digest-1",
        )

    with uow_factory() as uow:
        found = uow.drafts.existing_slugs(["draft-slug", "pub-slug", "free-slug"])
        assert found == frozenset({"draft-slug", "pub-slug"})
        assert uow.drafts.existing_slugs([]) == frozenset()


def test_get_many_current_and_atomic_batch_create_with_validation(
    session_factory,
) -> None:
    uow_factory = lambda: SqlAlchemyDraftUnitOfWork(session_factory)  # noqa: E731
    policy = Release0AvailabilityPolicy()
    rev1 = _build_revision("prob-b-1", "rev-b-1", "batch-one")
    rev2 = _build_revision("prob-b-2", "rev-b-2", "batch-two")

    with uow_factory() as uow:
        uow.drafts.create(rev1, NOW)
        uow.drafts.record_validation(rev1.validate(policy))
        uow.drafts.create(rev2, NOW)
        uow.drafts.record_validation(rev2.validate(policy))

    with uow_factory() as uow:
        fetched = uow.drafts.get_many_current(
            [ProblemId("prob-b-2"), ProblemId("missing-id"), ProblemId("prob-b-1")]
        )
        assert [item.problem_id.value for item in fetched] == ["prob-b-2", "prob-b-1"]
        assert uow.drafts.get_many_current([]) == ()

    # Verify rollback on error inside single UoW leaves 0 partial drafts
    rev3 = _build_revision("prob-b-3", "rev-b-3", "batch-three")
    with pytest.raises(RuntimeError, match="boom"):
        with uow_factory() as uow:
            uow.drafts.create(rev3, NOW)
            raise RuntimeError("boom")

    with session_factory() as session:
        assert session.get(ProblemModel, "prob-b-3") is None
        assert (
            session.scalar(
                select(ProblemRevisionModel).where(
                    ProblemRevisionModel.problem_id == "prob-b-3"
                )
            )
            is None
        )

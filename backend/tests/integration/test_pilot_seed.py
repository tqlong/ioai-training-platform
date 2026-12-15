from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, func, select
from tests.integration.database_environment import require_test_database_url

from ioai.adapters.database.problem_model import EditorialTransitionModel
from ioai.adapters.database.problem_repository import (
    SqlAlchemyAssessmentUnitOfWork,
    SqlAlchemyPublishedProblemReader,
)
from ioai.adapters.database.session import build_session_factory
from ioai.adapters.database.vocabulary_repository import SqlAlchemyVocabularyUnitOfWork
from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.problems.assessment import AssessSubmission, SubmissionCommand
from ioai.application.problems.learner_records import LearnerOutcome
from ioai.application.problems.public_queries import (
    ListPublishedProblems,
    PublicProblemQuery,
)
from ioai.application.problems.recommendations import (
    RecommendationContext,
    RecommendNextProblem,
)
from ioai.application.vocabulary.synchronize import SynchronizeVocabulary

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend.scripts.seed_pilot_problems import seed_pilot_bundle  # noqa: E402

DATABASE_URL = require_test_database_url()
NOW = datetime(2026, 12, 13, 12, 0, tzinfo=timezone.utc)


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
    factory = build_session_factory(engine)
    SynchronizeVocabulary(lambda: SqlAlchemyVocabularyUnitOfWork(factory))(
        load_generated_vocabulary()
    )
    yield factory
    command.downgrade(config, "base")
    engine.dispose()


def test_pilot_seed_publishes_30_problems_idempotently_and_supports_learner_flow(
    session_factory,
) -> None:
    first = seed_pilot_bundle(session_factory)
    assert first == {
        "dry_run": False,
        "reset": False,
        "total": 30,
        "imported": 30,
        "submitted": 30,
        "approved": 30,
        "published": 30,
        "skipped_already_published": 0,
    }

    second = seed_pilot_bundle(session_factory)
    assert second == {
        "dry_run": False,
        "reset": False,
        "total": 30,
        "imported": 0,
        "submitted": 0,
        "approved": 0,
        "published": 0,
        "skipped_already_published": 30,
    }

    with session_factory() as session:
        transition_count = session.scalar(
            select(func.count()).select_from(EditorialTransitionModel)
        )
        assert transition_count == 90

        page = ListPublishedProblems(SqlAlchemyPublishedProblemReader(session))(
            PublicProblemQuery(stage="AI_1_FOUNDATIONS", page_size=50)
        )
        assert page.total == 30
        assert len(page.items) == 30

        recommender = RecommendNextProblem(SqlAlchemyPublishedProblemReader(session))
        start = recommender(RecommendationContext(stage="AI_1_FOUNDATIONS"))
        assert start is not None
        assert start.difficulty_code == "INTRODUCTORY"

        next_rec = recommender(
            RecommendationContext(
                stage="AI_1_FOUNDATIONS",
                current_slug=start.slug,
                completed_slugs=(start.slug,),
            )
        )
        assert next_rec is not None
        assert next_rec.slug != start.slug

    counter = 0

    def _next_id() -> str:
        nonlocal counter
        counter += 1
        return f"attempt-{counter}"

    assess = AssessSubmission(
        lambda: SqlAlchemyAssessmentUnitOfWork(session_factory),
        _next_id,
        lambda: NOW,
    )

    numeric_attempt = assess(
        SubmissionCommand(
            slug="ai-foundations-vector-dot-product",
            submission_key="pilot-test-numeric-1",
            response={"type": "NUMERIC_ANSWER", "value": "-7"},
        )
    )
    assert numeric_attempt.outcome is LearnerOutcome.ACCEPTED_RESULT
    assert numeric_attempt.result["passed"] is True

    short_attempt = assess(
        SubmissionCommand(
            slug="ai-foundations-diagnose-overfitting-decision-tree",
            submission_key="pilot-test-short-1",
            response={
                "type": "SHORT_ANSWER",
                "text": (
                    "Overfitting happens when the tree memorizes noise; "
                    "limit max_depth and min_samples_leaf."
                ),
            },
        )
    )
    assert short_attempt.outcome is LearnerOutcome.PENDING_ASSESSMENT

    code_attempt = assess(
        SubmissionCommand(
            slug="ai-foundations-implement-precision-recall-f1",
            submission_key="pilot-test-code-1",
            response={
                "type": "CODE_FUNCTION",
                "code": (
                    "def classification_metrics(tp: int, fp: int, fn: int):\n"
                    "    p = tp / (tp + fp) if (tp + fp) else 0.0\n"
                    "    r = tp / (tp + fn) if (tp + fn) else 0.0\n"
                    "    f1 = 2 * p * r / (p + r) if (p + r) else 0.0\n"
                    "    return (p, r, f1)\n"
                ),
            },
        )
    )
    assert code_attempt.outcome is LearnerOutcome.PENDING_ASSESSMENT

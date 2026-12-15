from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from ioai.adapters.database.problem_repository import SqlAlchemyDraftUnitOfWork
from ioai.adapters.database.session import build_engine, build_session_factory
from ioai.adapters.database.settings import DatabaseSettings
from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.problems.bundles import BundleItemStatus, ImportProblemBundle
from ioai.application.problems.editorial import ApproveRevision, SubmitForReview
from ioai.application.problems.publication import PublishRevision
from ioai.domain.problems.workflow import ActorContext, EditorialStatus
from ioai.domain.vocabulary.availability import Release0AvailabilityPolicy

DEFAULT_BUNDLE_PATH = (
    Path(__file__).resolve().parents[1] / "data" / "pilot_ai_foundations_v1.json"
)

_TRUNCATE_PROBLEM_TABLES_SQL = text(
    "TRUNCATE TABLE "
    "assessment_decision, "
    "learner_attempt, "
    "problem_feedback, "
    "editorial_transition, "
    "published_snapshot, "
    "idempotency_record, "
    "scoring_component, "
    "response_configuration, "
    "prerequisite_reference, "
    "revision_topic, "
    "revision_competency, "
    "problem_revision, "
    "problem "
    "CASCADE"
)


def seed_pilot_bundle(
    session_factory: sessionmaker[Session],
    *,
    bundle_path: Path = DEFAULT_BUNDLE_PATH,
    reset: bool = False,
    confirm_reset: bool = False,
    dry_run: bool = False,
) -> dict[str, int | bool]:
    """Import, review, approve, and publish a curated pilot problem bundle."""
    if reset and not confirm_reset:
        raise ValueError(
            "Refusing to truncate database tables without --confirm-reset."
        )

    raw_bundle = json.loads(bundle_path.read_text(encoding="utf-8"))
    schema_version = str(raw_bundle["schema_version"])
    problems = list(raw_bundle["problems"])

    policy = Release0AvailabilityPolicy()
    known_vocabulary = frozenset(
        record.identity
        for record in load_generated_vocabulary()
        if record.status.value == "ACTIVE"
    )

    def draft_uow() -> SqlAlchemyDraftUnitOfWork:
        return SqlAlchemyDraftUnitOfWork(session_factory)

    if dry_run:
        dry_result = ImportProblemBundle(
            unit_of_work_factory=draft_uow,
            policy=policy,
            known_vocabulary=known_vocabulary,
            id_generator=lambda: str(uuid4()),
            clock=lambda: datetime.now(UTC),
        )(schema_version=schema_version, dry_run=True, problems=problems)
        ready = sum(
            1
            for item in dry_result.items
            if item.status is BundleItemStatus.READY and item.importable
        )
        return {
            "dry_run": True,
            "total": len(problems),
            "ready": ready,
            "issues": len(problems) - ready,
        }

    if reset:
        with session_factory() as session:
            session.execute(_TRUNCATE_PROBLEM_TABLES_SQL)
            session.commit()

    slugs = [str(item["slug"]) for item in problems]
    with draft_uow() as uow:
        existing = uow.drafts.existing_slugs(slugs)

    missing = [item for item in problems if str(item["slug"]) not in existing]
    imported_count = 0
    if missing:
        import_result = ImportProblemBundle(
            unit_of_work_factory=draft_uow,
            policy=policy,
            known_vocabulary=known_vocabulary,
            id_generator=lambda: str(uuid4()),
            clock=lambda: datetime.now(UTC),
        )(schema_version=schema_version, dry_run=False, problems=missing)
        imported_count = len(import_result.created)

    with draft_uow() as uow:
        summaries = {
            item.slug: item for item in uow.drafts.list() if item.slug in set(slugs)
        }

    submit_uc = SubmitForReview(
        unit_of_work_factory=draft_uow,
        policy=policy,
        id_generator=lambda: str(uuid4()),
        clock=lambda: datetime.now(UTC),
    )
    approve_uc = ApproveRevision(
        unit_of_work_factory=draft_uow,
        policy=policy,
        id_generator=lambda: str(uuid4()),
        clock=lambda: datetime.now(UTC),
    )
    publish_uc = PublishRevision(
        unit_of_work_factory=draft_uow,
        policy=policy,
        id_generator=lambda: str(uuid4()),
        clock=lambda: datetime.now(UTC),
    )

    submitted_count = 0
    approved_count = 0
    published_count = 0
    skipped_count = 0

    for slug in slugs:
        summary = summaries[slug]
        with draft_uow() as uow:
            rev = uow.drafts.get(summary.revision_id)

        if rev.status is EditorialStatus.PUBLISHED:
            skipped_count += 1
            continue

        if rev.status is EditorialStatus.DRAFT:
            rev = submit_uc(
                rev.revision_id,
                expected_version=rev.version,
                note=(
                    "Submitted curated Release 0 AI Foundations pilot problem "
                    "for editorial review."
                ),
                actor=ActorContext("pilot-curator"),
                operation_id=f"pilot-v1-submit-{slug}-{rev.revision_id.value}",
            )
            submitted_count += 1

        if rev.status is EditorialStatus.IN_REVIEW:
            rev = approve_uc(
                rev.revision_id,
                expected_version=rev.version,
                note=(
                    "Verified vocabulary codes, bilingual EN/VI clarity, "
                    "scoring rubric, and pedagogical alignment for Release 0 pilot."
                ),
                actor=ActorContext("pilot-reviewer"),
                operation_id=f"pilot-v1-approve-{slug}-{rev.revision_id.value}",
            )
            approved_count += 1

        if rev.status is EditorialStatus.APPROVED:
            publish_uc(
                rev.revision_id,
                expected_version=rev.version,
                note="Published curated Release 0 AI Foundations pilot snapshot.",
                actor=ActorContext("pilot-publisher"),
                idempotency_key=f"pilot-v1-publish-{slug}-{rev.revision_id.value}",
            )
            published_count += 1

    return {
        "dry_run": False,
        "reset": reset,
        "total": len(problems),
        "imported": imported_count,
        "submitted": submitted_count,
        "approved": approved_count,
        "published": published_count,
        "skipped_already_published": skipped_count,
    }


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Seed and publish curated Release 0 AI Foundations pilot problems."
    )
    parser.add_argument(
        "--bundle",
        type=Path,
        default=DEFAULT_BUNDLE_PATH,
        help="Path to the ImportProblemBundle v1.0 JSON file.",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Truncate existing problem/attempt/feedback tables before seeding.",
    )
    parser.add_argument(
        "--confirm-reset",
        action="store_true",
        help="Required safety confirmation when --reset is passed.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate the bundle against DB without modifying data.",
    )
    return parser.parse_args()


def main() -> None:
    args = _parse_args()
    engine = build_engine(DatabaseSettings.from_env())
    session_factory = build_session_factory(engine)
    try:
        result = seed_pilot_bundle(
            session_factory,
            bundle_path=args.bundle,
            reset=args.reset,
            confirm_reset=args.confirm_reset,
            dry_run=args.dry_run,
        )
    finally:
        engine.dispose()
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()

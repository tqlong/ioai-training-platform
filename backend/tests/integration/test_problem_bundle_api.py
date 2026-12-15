from __future__ import annotations

from collections.abc import Iterator

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from ioai.adapters.database.vocabulary_repository import (
    SqlAlchemyVocabularyUnitOfWork,
)
from ioai.adapters.vocabulary.runtime import load_generated_vocabulary
from ioai.application.vocabulary.synchronize import SynchronizeVocabulary
from ioai.entrypoints.api.factory import create_app
from ioai.entrypoints.api.settings import ApiSettings

from .database_environment import require_test_database_url
from .test_vocabulary_migration import alembic_config


@pytest.fixture(scope="module")
def api_client() -> Iterator[TestClient]:
    database_url = require_test_database_url()
    engine = create_engine(database_url)
    command.downgrade(alembic_config(), "base")
    command.upgrade(alembic_config(), "head")
    SynchronizeVocabulary(
        lambda: SqlAlchemyVocabularyUnitOfWork(
            sessionmaker(bind=engine, expire_on_commit=False)
        )
    )(load_generated_vocabulary())

    with TestClient(create_app(settings=ApiSettings(environment="test"))) as client:
        yield client

    command.downgrade(alembic_config(), "base")
    engine.dispose()


def test_import_template_dry_run_commit_public_isolation_and_export(
    api_client: TestClient,
) -> None:
    # 1. Fetch template (all 5 task types)
    tpl_resp = api_client.get("/api/v1/author/problems/import-template")
    assert tpl_resp.status_code == 200
    template = tpl_resp.json()
    assert template["schema_version"] == "1.0"
    assert len(template["problems"]) == 5

    # 2. Dry-run with mixed valid, warning, and error items
    valid_item = dict(template["problems"][0])
    warning_item = dict(template["problems"][1])
    warning_item["content"] = {
        **warning_item["content"],
        "title": {
            **warning_item["content"]["title"],
            "vi": "",
            "vi_state": "PENDING",
        },
    }
    error_item = dict(template["problems"][2])
    error_item["scoring"] = {
        **error_item["scoring"],
        "components": [
            {"method": "EXACT_MATCH", "weight": "0.5", "configuration": None}
        ],
    }

    dry_resp = api_client.post(
        "/api/v1/author/problems/import",
        json={
            "schema_version": "1.0",
            "dry_run": True,
            "problems": [valid_item, warning_item, error_item],
        },
    )
    assert dry_resp.status_code == 200
    dry_body = dry_resp.json()
    assert dry_body["dry_run"] is True
    assert [item["status"] for item in dry_body["items"]] == [
        "READY",
        "DRAFT_WITH_ISSUES",
        "ERROR",
    ]
    assert [item["importable"] for item in dry_body["items"]] == [True, True, False]
    assert dry_body["created"] == []

    # Nothing created during dry-run
    list_before = api_client.get("/api/v1/author/problems").json()
    assert list_before["count"] == 0

    # 3. Commit with unimportable item fails with 422 and creates nothing
    bad_commit = api_client.post(
        "/api/v1/author/problems/import",
        json={
            "schema_version": "1.0",
            "dry_run": False,
            "problems": [valid_item, error_item],
        },
    )
    assert bad_commit.status_code == 422
    assert bad_commit.json()["detail"]["code"] == "IMPORT_VALIDATION_FAILED"
    assert api_client.get("/api/v1/author/problems").json()["count"] == 0

    # 4. Commit selected importable items -> creates DRAFTs, isolated from public
    commit_resp = api_client.post(
        "/api/v1/author/problems/import",
        json={
            "schema_version": "1.0",
            "dry_run": False,
            "problems": [valid_item, warning_item],
        },
    )
    assert commit_resp.status_code == 200
    commit_body = commit_resp.json()
    assert len(commit_body["created"]) == 2
    created_ids = [item["problem_id"] for item in commit_body["created"]]

    author_list = api_client.get("/api/v1/author/problems").json()
    assert author_list["count"] == 2
    assert all(item["editorial_status"] == "DRAFT" for item in author_list["items"])

    # Public isolation check
    public_list = api_client.get("/api/v1/problems").json()
    assert public_list["total"] == 0

    # 5. Export selected problems
    export_resp = api_client.post(
        "/api/v1/author/problems/export",
        json={"problem_ids": created_ids},
    )
    assert export_resp.status_code == 200
    exported = export_resp.json()
    assert exported["schema_version"] == "1.0"
    assert len(exported["problems"]) == 2
    assert exported["problems"][0]["slug"] == valid_item["slug"]
    assert exported["problems"][1]["slug"] == warning_item["slug"]

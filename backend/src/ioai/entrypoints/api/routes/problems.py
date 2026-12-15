from __future__ import annotations

from typing import Protocol

from fastapi import APIRouter, HTTPException, Query, status

from ioai.application.problems.authoring import AuthorDraftListItem, PreviewResult
from ioai.application.problems.bundles import (
    BundleImportValidationError,
    ExportBundleResult,
    ImportBundleResult,
    InvalidBundleError,
)
from ioai.application.problems.errors import (
    DraftNotEditableError,
    DraftNotFoundError,
    DraftValidationError,
    IdempotencyConflictError,
    PublishedProblemNotFoundError,
    RevisionConflictError,
    SlugConflictError,
    SuccessorRevisionError,
)
from ioai.application.problems.payload import encode_revision_payload
from ioai.application.problems.publication import ArchivedProblem, PublishedSnapshot
from ioai.domain.problems.errors import (
    InvalidEditorialTransitionError,
    InvalidTransitionNoteError,
    ProblemDomainError,
)
from ioai.domain.problems.identity import ProblemId, RevisionId
from ioai.domain.problems.revision import ProblemRevision, ValidationReport
from ioai.domain.problems.workflow import EditorialStatus, EditorialTransition

from ..contracts.errors import ErrorResponse
from ..contracts.problems import (
    ArchiveProblemRequest,
    ArchiveProblemResponse,
    AuthorDraftListItemResponse,
    AuthorDraftListResponse,
    AuthorDraftResponse,
    CreatedImportedDraftResponse,
    CreateDraftRequest,
    EditorialCommandRequest,
    EditorialHistoryItemResponse,
    EditorialHistoryResponse,
    ExportProblemsRequest,
    ImportItemAssessmentResponse,
    ImportItemErrorResponse,
    ImportProblemsRequest,
    ImportProblemsResponse,
    PreviewDraftRequest,
    PreviewResponse,
    ProblemBundleItemPayload,
    ProblemBundleResponse,
    PublicationResponse,
    PublishRevisionRequest,
    SaveDraftRequest,
    StartRevisionRequest,
    ValidateDraftRequest,
    ValidationIssueResponse,
    ValidationReportResponse,
)


class AuthorProblemService(Protocol):
    def create(self) -> ProblemRevision: ...

    def list(
        self, *, search: str | None = None, status: EditorialStatus | None = None
    ) -> tuple[AuthorDraftListItem, ...]: ...

    def get(self, problem_id: ProblemId) -> ProblemRevision: ...

    def get_revision(self, revision_id: RevisionId) -> ProblemRevision: ...

    def save(
        self, revision_id: RevisionId, request: SaveDraftRequest
    ) -> ProblemRevision: ...

    def validate(
        self, revision_id: RevisionId, expected_version: int
    ) -> ValidationReport: ...

    def preview(
        self, revision_id: RevisionId, request: PreviewDraftRequest
    ) -> PreviewResult: ...

    def transition(
        self,
        revision_id: RevisionId,
        request: EditorialCommandRequest,
        target: EditorialStatus,
    ) -> ProblemRevision: ...

    def list_history(
        self, revision_id: RevisionId
    ) -> tuple[EditorialTransition, ...]: ...

    def publish(
        self, revision_id: RevisionId, request: PublishRevisionRequest
    ) -> PublishedSnapshot: ...

    def start_revision(
        self, problem_id: ProblemId, request: StartRevisionRequest
    ) -> ProblemRevision: ...

    def archive(
        self, problem_id: ProblemId, request: ArchiveProblemRequest
    ) -> ArchivedProblem: ...

    def import_template(self) -> ExportBundleResult: ...

    def export_bundle(self, request: ExportProblemsRequest) -> ExportBundleResult: ...

    def import_bundle(self, request: ImportProblemsRequest) -> ImportBundleResult: ...


def author_problem_router(service: AuthorProblemService) -> APIRouter:
    router = APIRouter(prefix="/author/problems", tags=["author-problems"])

    @router.post(
        "",
        response_model=AuthorDraftResponse,
        status_code=status.HTTP_201_CREATED,
        responses={422: {"model": ErrorResponse}},
    )
    def create_draft(request: CreateDraftRequest) -> AuthorDraftResponse:
        del request
        return _draft_response(service.create())

    @router.get("", response_model=AuthorDraftListResponse)
    def list_drafts(
        search: str | None = Query(default=None, min_length=1, max_length=128),
        editorial_status: EditorialStatus | None = None,
    ) -> AuthorDraftListResponse:
        items = [
            _summary_response(item)
            for item in service.list(search=search, status=editorial_status)
        ]
        return AuthorDraftListResponse(items=items, count=len(items))

    @router.get("/import-template", response_model=ProblemBundleResponse)
    def get_import_template() -> ProblemBundleResponse:
        return _bundle_response(service.import_template())

    @router.post(
        "/export",
        response_model=ProblemBundleResponse,
        responses={422: {"model": ErrorResponse}},
    )
    def export_problems(request: ExportProblemsRequest) -> ProblemBundleResponse:
        try:
            return _bundle_response(service.export_bundle(request))
        except (ValueError, ProblemDomainError) as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={"code": "INVALID_EXPORT_FILTER", "message": str(error)},
            ) from error

    @router.post(
        "/import",
        response_model=ImportProblemsResponse,
        responses={422: {"model": ErrorResponse}},
    )
    def import_problems(request: ImportProblemsRequest) -> ImportProblemsResponse:
        try:
            return _import_response(service.import_bundle(request))
        except InvalidBundleError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={"code": "INVALID_BUNDLE", "message": str(error)},
            ) from error
        except BundleImportValidationError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "IMPORT_VALIDATION_FAILED",
                    "message": str(error),
                    "report": _import_response(error.result).model_dump(mode="json"),
                },
            ) from error

    @router.get(
        "/{problem_id}",
        response_model=AuthorDraftResponse,
        responses={404: {"model": ErrorResponse}},
    )
    def read_draft(problem_id: str) -> AuthorDraftResponse:
        try:
            return _draft_response(service.get(ProblemId(problem_id)))
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error

    @router.post(
        "/{problem_id}/revisions",
        response_model=AuthorDraftResponse,
        status_code=status.HTTP_201_CREATED,
        responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    )
    def start_revision(
        problem_id: str, request: StartRevisionRequest
    ) -> AuthorDraftResponse:
        try:
            return _draft_response(
                service.start_revision(ProblemId(problem_id), request)
            )
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer revision version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except SuccessorRevisionError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "SUCCESSOR_CONFLICT", "message": str(error)},
            ) from error
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Revision not found."},
            ) from error

    @router.post(
        "/{problem_id}/archive",
        response_model=ArchiveProblemResponse,
        responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    )
    def archive_problem(
        problem_id: str, request: ArchiveProblemRequest
    ) -> ArchiveProblemResponse:
        try:
            result = service.archive(ProblemId(problem_id), request)
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer public revision version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except PublishedProblemNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "PUBLIC_NOT_FOUND", "message": str(error)},
            ) from error
        except (InvalidEditorialTransitionError, InvalidTransitionNoteError) as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "WORKFLOW_INVALID", "message": str(error)},
            ) from error
        return ArchiveProblemResponse(
            problem_id=result.problem_id.value,
            slug=result.slug.value,
            archived_at=result.archived_at,
        )

    return router


def author_revision_router(service: AuthorProblemService) -> APIRouter:
    router = APIRouter(prefix="/author/revisions", tags=["author-revisions"])

    @router.get(
        "/{revision_id}",
        response_model=AuthorDraftResponse,
        responses={404: {"model": ErrorResponse}},
    )
    def read_revision(revision_id: str) -> AuthorDraftResponse:
        try:
            return _draft_response(service.get_revision(RevisionId(revision_id)))
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Revision not found."},
            ) from error

    @router.put(
        "/{revision_id}",
        response_model=AuthorDraftResponse,
        responses={
            404: {"model": ErrorResponse},
            409: {"model": ErrorResponse},
            422: {"model": ErrorResponse},
        },
    )
    def save_draft(revision_id: str, request: SaveDraftRequest) -> AuthorDraftResponse:
        try:
            return _draft_response(service.save(RevisionId(revision_id), request))
        except DraftNotEditableError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_NOT_EDITABLE",
                    "message": (
                        f"Revision {error.revision_id.value} is in "
                        f"{error.status.value} status and cannot be edited."
                    ),
                },
            ) from error
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer draft version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error
        except ProblemDomainError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "DRAFT_PAYLOAD_INVALID",
                    "message": "The draft contains inconsistent field values.",
                },
            ) from error

    @router.post(
        "/{revision_id}/validate",
        response_model=ValidationReportResponse,
        responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    )
    def validate_draft(
        revision_id: str, request: ValidateDraftRequest
    ) -> ValidationReportResponse:
        identity = RevisionId(revision_id)
        try:
            return _validation_response(
                service.validate(identity, request.expected_version)
            )
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer draft version exists.",
                    "current_version": error.current_version,
                },
            ) from error

        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error

    @router.post(
        "/{revision_id}/preview",
        response_model=PreviewResponse,
        responses={404: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    )
    def preview_draft(
        revision_id: str, request: PreviewDraftRequest
    ) -> PreviewResponse:
        identity = RevisionId(revision_id)
        try:
            return _preview_response(service.preview(identity, request))
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer draft version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error

    def transition_revision(
        revision_id: str,
        request: EditorialCommandRequest,
        target: EditorialStatus,
    ) -> AuthorDraftResponse:
        try:
            return _draft_response(
                service.transition(RevisionId(revision_id), request, target)
            )
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer revision version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except DraftValidationError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "VALIDATION_BLOCKED",
                    "message": "Resolve publication-blocking validation errors.",
                    "validation": _validation_response(error.report).model_dump(
                        mode="json"
                    ),
                },
            ) from error
        except (InvalidEditorialTransitionError, InvalidTransitionNoteError) as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "WORKFLOW_INVALID", "message": str(error)},
            ) from error
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error

    @router.post(
        "/{revision_id}/submit-review",
        response_model=AuthorDraftResponse,
        responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    )
    def submit_review(
        revision_id: str, request: EditorialCommandRequest
    ) -> AuthorDraftResponse:
        return transition_revision(revision_id, request, EditorialStatus.IN_REVIEW)

    @router.post(
        "/{revision_id}/request-changes",
        response_model=AuthorDraftResponse,
        responses={409: {"model": ErrorResponse}},
    )
    def request_changes(
        revision_id: str, request: EditorialCommandRequest
    ) -> AuthorDraftResponse:
        return transition_revision(
            revision_id, request, EditorialStatus.CHANGES_REQUESTED
        )

    @router.post(
        "/{revision_id}/approve",
        response_model=AuthorDraftResponse,
        responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    )
    def approve_revision(
        revision_id: str, request: EditorialCommandRequest
    ) -> AuthorDraftResponse:
        return transition_revision(revision_id, request, EditorialStatus.APPROVED)

    @router.get(
        "/{revision_id}/history",
        response_model=EditorialHistoryResponse,
        responses={404: {"model": ErrorResponse}},
    )
    def editorial_history(revision_id: str) -> EditorialHistoryResponse:
        try:
            items = service.list_history(RevisionId(revision_id))
        except DraftNotFoundError as error:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DRAFT_NOT_FOUND", "message": "Draft not found."},
            ) from error
        return EditorialHistoryResponse(
            items=[
                EditorialHistoryItemResponse(
                    source_status=item.source.value,
                    target_status=item.target.value,
                    note=item.note,
                    actor_context=item.actor.label,
                    occurred_at=item.occurred_at,
                    operation_id=item.operation_id,
                )
                for item in items
            ]
        )

    @router.post(
        "/{revision_id}/publish",
        response_model=PublicationResponse,
        responses={409: {"model": ErrorResponse}, 422: {"model": ErrorResponse}},
    )
    def publish_revision(
        revision_id: str, request: PublishRevisionRequest
    ) -> PublicationResponse:
        try:
            result = service.publish(RevisionId(revision_id), request)
        except RevisionConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "REVISION_CONFLICT",
                    "message": "A newer revision version exists.",
                    "current_version": error.current_version,
                },
            ) from error
        except DraftValidationError as error:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "VALIDATION_BLOCKED",
                    "message": "The approved revision is no longer publishable.",
                    "validation": _validation_response(error.report).model_dump(
                        mode="json"
                    ),
                },
            ) from error
        except SlugConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "SLUG_CONFLICT", "message": str(error)},
            ) from error
        except IdempotencyConflictError as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "IDEMPOTENCY_CONFLICT", "message": str(error)},
            ) from error
        except (InvalidEditorialTransitionError, InvalidTransitionNoteError) as error:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "WORKFLOW_INVALID", "message": str(error)},
            ) from error
        return PublicationResponse(
            snapshot_id=result.snapshot_id,
            slug=result.slug.value,
            public_url=f"/problems/{result.slug.value}",
            published_at=result.published_at,
        )

    return router


def _validation_response(report: ValidationReport) -> ValidationReportResponse:
    def issue(value):
        return ValidationIssueResponse(
            code=value.code,
            section=value.section.value,
            field_path=value.field_path,
            message=value.message,
            severity=value.severity.value,
        )

    return ValidationReportResponse(
        revision_id=report.revision_id.value,
        revision_version=report.revision_version,
        errors=[issue(value) for value in report.errors],
        warnings=[issue(value) for value in report.warnings],
        publication_eligible=report.publication_eligible,
    )


def _preview_response(result: PreviewResult) -> PreviewResponse:
    revision = result.revision
    encoded = encode_revision_payload(
        revision.content, revision.metadata, revision.response, revision.scoring
    )
    content = encoded["content"] or {}
    metadata = encoded["metadata"] or {}
    response = encoded["response"] or None
    issues = [*result.report.errors, *result.report.warnings]
    return PreviewResponse(
        marker="Draft preview - not public",
        learner_problem={
            "slug": revision.slug.value if revision.slug else None,
            "title": _learner_localized(content.get("title")),
            "summary": _learner_localized(content.get("summary")),
            "objectives": [
                _learner_localized(item) for item in content.get("objectives", [])
            ],
            "blocks": [
                {
                    "kind": item.get("kind"),
                    "content": _learner_localized(item.get("content")),
                    "order": item.get("order"),
                    "reveal_order": item.get("reveal_order"),
                }
                for item in content.get("blocks", [])
                if isinstance(item, dict)
            ],
            "stage": metadata.get("stage"),
            "difficulty": metadata.get("difficulty"),
            "topics": metadata.get("topics", []),
            "prerequisites": metadata.get("prerequisites", []),
            "task_type": metadata.get("task_type"),
            "expected_minutes": metadata.get("expected_minutes"),
            "resources": metadata.get("resources"),
            "response_schema": _safe_response_schema(response),
        },
        author_issues=[
            ValidationIssueResponse(
                code=item.code,
                section=item.section.value,
                field_path=item.field_path,
                message=item.message,
                severity=item.severity.value,
            )
            for item in issues
        ],
    )


def _safe_response_schema(
    response: dict[str, object] | None,
) -> dict[str, object] | None:
    if response is None:
        return None
    allowed = {
        "type",
        "choices",
        "unit",
        "language",
        "signature",
        "starter_code",
        "public_tests",
    }
    safe = {key: value for key, value in response.items() if key in allowed}
    choices = safe.get("choices")
    if isinstance(choices, list):
        safe["choices"] = [
            {
                "id": choice.get("id"),
                "content": _learner_localized(choice.get("content")),
            }
            for choice in choices
            if isinstance(choice, dict)
        ]
    return safe


def _learner_localized(value: object) -> dict[str, object] | None:
    if not isinstance(value, dict):
        return None
    return {"en": value.get("en"), "vi": value.get("vi")}


def _draft_response(revision: ProblemRevision) -> AuthorDraftResponse:
    encoded = encode_revision_payload(
        revision.content, revision.metadata, revision.response, revision.scoring
    )
    return AuthorDraftResponse(
        problem_id=revision.problem_id.value,
        revision_id=revision.revision_id.value,
        version=revision.version,
        editorial_status=revision.status.value,
        slug=revision.slug.value if revision.slug else None,
        content=encoded.get("content"),
        metadata=encoded.get("metadata"),
        response=encoded.get("response"),
        scoring=encoded.get("scoring"),
    )


def _summary_response(item: AuthorDraftListItem) -> AuthorDraftListItemResponse:
    return AuthorDraftListItemResponse(
        problem_id=item.problem_id.value,
        revision_id=item.revision_id.value,
        version=item.version,
        editorial_status=item.status.value,
        last_saved_at=item.last_saved_at,
        validation_summary=item.validation_summary,
        title=item.title,
        slug=item.slug,
        summary=item.summary,
    )


def _bundle_response(result: ExportBundleResult) -> ProblemBundleResponse:
    return ProblemBundleResponse(
        schema_version=result.schema_version,
        exported_at=result.exported_at,
        problems=[ProblemBundleItemPayload(**item) for item in result.problems],
    )


def _import_response(result: ImportBundleResult) -> ImportProblemsResponse:
    def _issue(value) -> ValidationIssueResponse:
        return ValidationIssueResponse(
            code=value.code,
            section=value.section.value,
            field_path=value.field_path,
            message=value.message,
            severity=value.severity.value,
        )

    return ImportProblemsResponse(
        schema_version=result.schema_version,
        dry_run=result.dry_run,
        items=[
            ImportItemAssessmentResponse(
                index=item.index,
                title=item.title,
                slug=item.slug,
                task_type=item.task_type,
                stage=item.stage,
                difficulty=item.difficulty,
                status=item.status.value,
                importable=item.importable,
                errors=[
                    ImportItemErrorResponse(
                        code=err.code,
                        field_path=err.field_path,
                        message=err.message,
                    )
                    for err in item.errors
                ],
                validation_errors=[_issue(v) for v in item.validation_errors],
                validation_warnings=[_issue(v) for v in item.validation_warnings],
                preview=item.preview,
            )
            for item in result.items
        ],
        created=[
            CreatedImportedDraftResponse(
                index=item.index,
                problem_id=item.problem_id,
                revision_id=item.revision_id,
                slug=item.slug,
                title=item.title,
            )
            for item in result.created
        ],
    )

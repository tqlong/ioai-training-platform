# Bulk Problem JSON Import/Export Design (Release 0 — Approach A)

**Date:** 2026-12-10  
**Status:** Approved

## 1. Goals & Scope

- **Goal:** Enable authors to export multiple problems to a single `.json` bundle (both single-type and mixed-type sets across all 5 Release 0 task types: `QUIZ_SINGLE`, `QUIZ_MULTIPLE`, `NUMERIC_ANSWER`, `SHORT_ANSWER`, `CODE_FUNCTION`) and bulk-import `.json` bundles into IOAI Studio as new `DRAFT` revisions.
- **Non-Goals (Release 0):**
  - No `.xlsx`, `.csv`, `.zip`, or PDF import/export.
  - No upsert/overwrite of existing problems or published snapshots.
  - No automatic review approval or automatic publication on import.
  - No changes to public learner endpoints (`/api/v1/problems...`).
- **Anti-Goals:**
  - Never bypass the editorial workflow (`DRAFT -> IN_REVIEW -> CHANGES_REQUESTED -> APPROVED -> PUBLISHED -> ARCHIVED`).
  - Never leave partial/corrupt drafts behind if a commit fails (atomic single-transaction commit).

## 2. Architecture (Approach A — Pure JSON API + Dry-Run/Commit)

- Reuse `encode_revision_payload`, `decode_revision_payload`, `ProblemRevision.validate(policy)`, and `DraftUnitOfWork`.
- No database migrations and no external dependencies.
- Batch limit: **max 200 problems per import request**.

## 3. JSON Bundle Schema (`schema_version: "1.0"`)

```json
{
  "schema_version": "1.0",
  "exported_at": "2026-12-10T11:00:00Z",
  "problems": [
    {
      "slug": "confusion-matrix-basics",
      "content": { "title": {}, "summary": {}, "objectives": [], "blocks": [] },
      "metadata": { "stage": ["PATHWAY_STAGE", "AI_1_FOUNDATIONS"], "task_type": ["TASK_TYPE", "QUIZ_SINGLE"] },
      "response": { "type": "QUIZ_SINGLE", "choices": [], "correct_choice_id": "a" },
      "scoring": { "response_type": "QUIZ_SINGLE", "pass_threshold": "1.0", "components": [] }
    }
  ]
}
```

- Exported items may include informational `source_problem_id` and `source_editorial_status`; these are ignored on import so every imported item receives a fresh `problem_id` and `revision_id` in `DRAFT` status.

## 4. Backend Endpoints (`/api/v1/author/problems/...`)

1. `GET /api/v1/author/problems/import-template` — Returns a valid 5-problem bundle covering all 5 Release 0 task types, built from domain objects.
2. `POST /api/v1/author/problems/export` — Exports selected `problem_ids` or filtered problems as a `schema_version: "1.0"` JSON bundle.
3. `POST /api/v1/author/problems/import` — Accepts `{ schema_version, dry_run, problems }`:
   - `dry_run: true`: Validates schema, domain invariants, active canonical vocabulary codes, intra-batch & DB slug collisions, and Release 0 validation rules without writing to DB.
   - `dry_run: false`: Re-validates and creates all submitted `DRAFT` revisions + `validation_summary` in a single atomic transaction (or returns 422 if any item is not importable).

## 5. Item Classification on Dry-Run

- `READY` (`importable: true`): Valid structure, unique slug, 0 validation errors/warnings. Default checked.
- `DRAFT_WITH_ISSUES` (`importable: true`): Valid enough to save as `DRAFT`, but has validation errors/warnings (e.g., pending VI translation or missing optional fields). Default checked.
- `ERROR` (`importable: false`): Structural/domain/vocabulary error or slug collision. Checkbox disabled.

## 6. Studio UI

- `/author/problems`:
  - Row selection checkboxes + header "Select all".
  - Actions: **Import JSON** (links to `/author/problems/import`), **Export JSON** (selected or filtered), and **Download template**.
- `/author/problems/import`:
  - File picker / drag-and-drop `.json` + **Download template (5 types)** button.
  - Compact summary table:
    - Column 1: Checkbox (disabled for `ERROR`).
    - Column 2: `#`, Title, Task type, Slug.
    - Column 3: Concise status & error summary directly in the cell (no expanded error rows underneath).
    - Column 4: **`View` button on EVERY row** (including valid/no-error rows) opening a detail modal with full structured preview + structural errors + validation issues.
  - Footer: Selected count + **Back to problems** + **Import N drafts**.

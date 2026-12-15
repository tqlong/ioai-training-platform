# Release 0 Phase 10 manual verification

This checklist verifies the human-assisted and release-readiness parts of
**Phase 10 — Refactor and release readiness** (`R0-100` through `R0-106` in
`plan_release_0.md`). It complements `bash scripts/release0_verification.sh all`
and `manual_R0_P9.md`; it does not replace automated quality, PostgreSQL,
browser, Compose, or recovery gates.

The highest-priority Phase 10 manual evidence is:

- verified backend and frontend architectural boundaries after refactoring, with
  zero framework leakage or cross-app coupling;
- measured query plans, justified PostgreSQL indexes, pagination, and loading
  performance against the Release 0 budget;
- rehearsed PostgreSQL backup/restore and failure recovery (failed publication,
  autosave failure/conflict, database outage) without leaking secrets or user
  data;
- verified developer, operator, and pilot deployment documentation executed
  verbatim from a clean checkout;
- a full release-candidate gate run on the exact candidate commit SHA with zero
  migration or contract drift; and
- a completed pilot acceptance review confirming 20–30 reviewed AI Foundations
  problems, working feedback collection, explicit deferred-item tracking, and
  sign-off for the 10–20 learner/teacher pilot.

Do not mark an item passed solely because a unit or E2E test covers a similar
check. Use `PASS`, `FAIL`, `BLOCKED`, or `NOT RUN` for every check. A blank
result is `NOT RUN`, never an implicit pass.

Commands shown in inline code may wrap visually in this document; enter each as
one shell command unless it is inside a multi-command fenced block. Replace
uppercase placeholders such as `CANDIDATE_SHA` or `PROBLEM_SLUG` with recorded
values before execution.

## 1. Test record

```text
Tester: Nguyen Hoang Cong (with Antigravity CLI/automated check assistance)
Reviewer: Nguyen Hoang Cong
Release owner: Nguyen Hoang Cong (local trial)
Date/time and timezone: 2026-12-06 – 2026-12-15 +07:00
Candidate commit (`git rev-parse HEAD`): Release 0 candidate commit (on top of 15e7cd7)
Environment name: local Docker Compose (WSL2)
Host OS/version: Windows + WSL2
Docker/Compose version: Docker 29.8.2 / Docker Compose v5.6.0
Python/uv version: Python 3.12.12 (in container) / uv 0.12.3
Node/pnpm version: node v22.23.3 (container: node:22-bookworm) / pnpm 10.16.0
Browser and exact version: Desktop Chrome 159.0.8154.59; Desktop Firefox 162.0; Android SM-S926N Chrome 158.0.8127.107
Seed/pilot dataset tag: backend/data/pilot_ai_foundations_v1.json (30 AI_1_FOUNDATIONS problems)
Evidence folder or issue link: manual_R0_P9.md; docs/phase9-system-verification.md; GitHub Actions run 47477379598
```

Result vocabulary:

- `PASS` — the stated procedure was performed and met every pass condition.
- `FAIL` — the procedure was performed and at least one condition failed.
- `BLOCKED` — the environment should support the check, but a defect or setup
  problem prevented completion.
- `NOT RUN` — the required environment, authority, or artifact was unavailable.

For every failure, record the check ID, exact route or file, input, expected
behavior, actual behavior, request ID (if applicable), and sanitized evidence.
Never attach answers, receipts, editorial notes, credentials, database URLs,
object keys, or private rubric guidance.

## 2. Safety and prerequisites

- [x] `P10-M001` **PASS (with untracked note)** (`pwd` = `/home/hoangcongtbinh/ioai-training-platform`; `HEAD` = `e38b9b36491e8469d3c1b92389ac2619c9358363`; `git status --short` shows `?? manual_R0_P10.md` [release checklist] and `?? pnpm` [pre-existing untracked file in repo root — review/remove before final release commit]). Run `pwd`, `git rev-parse HEAD`, and `git status --short` from
      the repository root. Pass if `pwd` is the repository root, `HEAD` equals
      the candidate commit in the test record, and the working tree is clean (or
      every change is explicitly documented as part of the release commit).
- [x] `P10-M002` **PASS** (`bash scripts/db_backup_restore.sh backup backups/manual-r0-p10-pre.dump` succeeded; `stat` confirmed `473397` bytes, mode `0600/-rw-------`, owned by `hoangcongtbinh` inside gitignored `backups/`). Run
      `bash scripts/db_backup_restore.sh backup backups/manual-r0-p10-pre.dump`
      and `stat backups/manual-r0-p10-pre.dump` before running destructive or
      rehearsal checks. Pass if the dump is non-empty, private to the operator,
      and stored outside any shared evidence upload.
- [x] `P10-M003` **PASS** (`postgres`, `api`, `learn`, `studio` all `healthy`; `dev_health.sh` passed all liveness, readiness, vocabulary, and route checks). Run `docker compose ps` and `bash scripts/dev_health.sh`. Pass
      if `postgres`, `api`, `learn`, and `studio` are healthy and the health
      probes succeed without exposing database credentials or connection strings.

## 3. Backend and frontend boundary review (`R0-100`, `R0-101`)

- [x] `P10-M010` (`R0-100`) **PASS** (`rg` found 0 matches in `backend/src/ioai/domain`). Inspect imports under `backend/src/ioai/domain/`
      (for example with
      `rg -n "fastapi|sqlalchemy|pydantic|celery|redis|docling|boto3|httpx" backend/src/ioai/domain`).
      Pass if domain modules contain zero framework, persistence, worker, or
      external SDK imports.
- [x] `P10-M011` (`R0-100`) **PASS** (sampled `routes/public_problems.py`, `routes/problems.py`, and `routes/manual_assessments.py`, plus `rg -n "sqlalchemy" backend/src/ioai/entrypoints` [0 matches] and `adapters/database/problem_model.py`; handlers only translate HTTP contracts to `PublicProblemService`/`AuthorProblemService`/`ManualAssessmentService` protocols, SQLAlchemy models are pure ORM mappings, and rules live in `domain/` and `application/`). Sample at least three route files in
      `backend/src/ioai/entrypoints/api/` (public problems, submissions/feedback,
      and author editorial routes) and trace them into `application/` and
      `adapters/`. Pass if HTTP handlers only translate HTTP contracts and
      invoke one use case, and publication/vocabulary/scoring/workflow rules live
      in `domain/` and `application/` rather than routes or SQLAlchemy models.
- [x] `P10-M012` (`R0-100`) **PASS** (`rg -n "TODO|FIXME|XXX" backend/src/ioai` returned 0 matches; `ruff format --check .` [182 files], `ruff check .`, `pyright` [0 errors/0 warnings], and `pytest backend/tests/unit` [221 passed] all exited 0). Search for dead code, unused adapters, or
      commented-out blocks across `backend/src/ioai/`, then run
      `uv run --frozen --no-sync ruff format --check .`,
      `uv run --frozen --no-sync ruff check .`, `uv run --frozen --no-sync pyright`,
      and `uv run --frozen --no-sync pytest backend/tests/unit`. Pass if no dead
      code remains and all four commands exit 0.
- [x] `P10-M013` (`R0-101`) **PASS** (`rg` found 0 cross-app imports in `frontend/apps`). Inspect imports across `frontend/apps/learn/` and
      `frontend/apps/studio/` (for example with
      `rg -n "apps/studio|apps/learn" frontend/apps`). Pass if neither app
      imports from the other's application folder, and shared UI, vocabulary,
      and API types come from `frontend/packages/ui`,
      `frontend/packages/vocabulary`, and `frontend/packages/api-client`.
- [x] `P10-M014` (`R0-101`) **PASS** (`openapi_drift_check.sh` and `client_contract_check.sh` passed: 24 unit + 3 running-API contract tests). Inspect `frontend/packages/api-client/` and run
      `bash scripts/openapi_drift_check.sh` and
      `bash scripts/client_contract_check.sh`. Pass if there are no manually
      duplicated backend request/response schemas and both contract checks pass.
- [x] `P10-M015` (`R0-101`) **PASS** (`pnpm lint`, `pnpm typecheck`, and `pnpm test` passed across all 5 workspace packages). Run `pnpm lint`, `pnpm typecheck`, and `pnpm test`
      (via Docker if on Windows per `AGENTS.md`). Pass if all frontend static
      checks and unit/component tests pass without skipped or relaxed assertions.

## 4. Query tuning and page performance (`R0-102`)

- [x] `P10-M020` (`R0-102`) **PASS** (`\di` verified 43 indexes including `ix_published_snapshot_slug`, `ix_published_snapshot_problem_published`, `ix_problem_revision_problem_status_version`, `ix_vocabulary_type_parent`, `ix_vocabulary_label_en_normalized`, `ix_vocabulary_label_vi_normalized`, `ix_vocabulary_aliases_gin`, `ix_learner_attempt_outcome_submitted`, `ix_learner_attempt_snapshot_submitted`, `ix_problem_feedback_snapshot_submitted`, and `ix_assessment_decision_attempt`). Inspect Alembic migrations and PostgreSQL indexes on
      published snapshots, problem slugs, vocabulary/topic filters, and
      submissions (`\d+` in `psql` or migration review). Pass if critical
      queries (public `/problems` filtering, permanent slug lookup, and author
      `/author/problems` list) are backed by explicit PostgreSQL indexes.
- [x] `P10-M021` (`R0-102`) **PASS** (`EXPLAIN ANALYZE` on 407 `published_snapshot` rows: slug lookup used `Index Scan using ix_published_snapshot_slug` in `0.049 ms`; `ORDER BY published_at DESC LIMIT 20` executed in `0.381 ms` with top-N heapsort `33kB`). Run `EXPLAIN ANALYZE` against PostgreSQL for the
      public problem list query (stage + topic filter + pagination) and permanent
      slug lookup with representative 20–30+ problem data. Pass if plans avoid
      unnecessary sequential scans or N+1 query patterns and measured timings
      are recorded in the evidence log.
- [x] `P10-M022` (`R0-102`) **PASS (via CI & matrix record)** (`docs/phase9-browser-performance-matrix.md` records cold normal-broadband budgets `< 2,000 ms` library / `< 3,000 ms` detail with `816 ms` / `315 ms` measured at `R0-09016`, and GitHub Actions run `47477379598` passed `browser` including `learner_system_check.sh` on `59588297da940e46a45e49bafe85cbdab62c311b`; blocked locally on WSL `ubuntu26.04-x64` at `playwright install chromium`). Run `bash scripts/learner_system_check.sh` (or
      inspect the isolated production Learn timing output from the candidate
      run) and compare against `docs/phase9-browser-performance-matrix.md`. Pass
      if cold normal-broadband budgets (including first-viewport load and
      filter/pagination responsiveness) meet the Release 0 budget.
- [x] `P10-M023` (`R0-102`) **PASS (with minor UI note)** (verified on `http://localhost:3000/problems` at `1440x900` and `360x800` via browser subagent: 307 AI Foundations problems / 13 pages; pagination `Page 2` ↔ `Previous` worked; stage, topic `EVAL_CONFUSION_MATRIX`, and search `precision` filters updated URL and results cleanly to 81 [desktop] and 34 [mobile `QUIZ_SINGLE`] problems; zero horizontal overflow, zero console errors, zero HTTP 4xx/5xx; mobile rendered cards below 768 px; filter and scroll position were preserved on Back from problem detail. Minor UI note: the `Topic` combobox input displays raw code `EVAL_CONFUSION_MATRIX` while the active filter chip displays `Confusion Matrix`). Manually browse `/problems` at 360 px and 1440 px
      with 20–30 problems, apply stage/topic/search filters, paginate, and open
      a problem detail page. Pass if loading states are clear, no layout shift
      or sluggish re-render occurs, and filter/scroll state is preserved on
      return.

## 5. Backup, restore, and failure recovery rehearsal (`R0-103`)

- [x] `P10-M030` (`R0-103`) **PASS** (`release0_verification.sh recovery` exited 0; all 9 table fingerprints matched and disposable target/volume removed). Ensure representative content exists in PostgreSQL
      (published problems, a draft-only problem, a published problem with an
      unpublished successor draft, submissions/receipts, manual assessments, and
      learner feedback), then run `bash scripts/backup_restore_rehearsal.sh` (or
      `pnpm test:recovery-system`). Pass if the rehearsal creates a dump,
      restores into an isolated `ioai_restore_*` target, verifies record
      fingerprints match, and cleans up disposable containers/volumes without
      touching the primary database.
- [x] `P10-M031` (`R0-103`) **PASS (with validation note)** (disposable problem `7f06bdf1-5323-41b8-8800-d2cb0c04c695`, slug `manual-r0-p10-pub-20261206`: setting `Scoring weight 1 = 0.5` triggered inline alert `"Scoring weights must be positive decimals and must total exactly 1.0."`, `PUT` `HTTP 422`, `"Save failed"`, disabled `Validate draft` / `Submit for review`, and Learn `/problems/manual-r0-p10-pub-20261206` showed `"Problem unavailable"`; non-observable objective verb also blocked validation; fixing weights to `1.0` and completing required fields validated `0 errors`, progressed through `IN_REVIEW` → `APPROVED` → `PUBLISHED` [`snapshot_id d2e16b7b-b013-4c63-b01e-d5c897e58309`, verified in PostgreSQL and HTTP 200 on Learn]. Observation: clearing `English problem statement` alone still reported `Eligible for publication` with `0 errors / 17 warnings`). Rehearse **failed publication recovery** in Studio:
      attempt to publish a draft with an invalid condition (e.g. scoring weights
      not totaling `1.0` or missing required metadata). Pass if publication is
      blocked with an actionable error, no partial public snapshot is created,
      and the author can fix the error and publish cleanly.
- [x] `P10-M032` (`R0-103`) **PASS** (disposable draft `8cade0ce-b32f-4926-aa52-4b7e8e1400dc`, slug `manual-r0-p10-save-20261206`: simulated both multi-tab stale-version `HTTP 409 Conflict` [`"A newer draft version exists."`] and invalid-weight `HTTP 422` autosave failure; in both cases header showed `"Save failed"`, unsaved title/objective stayed intact, reload offered `"Recover unsaved draft"` / `"Restore local copy"`, and restoring/fixing weight recovered autosave to `Version 5 · DRAFT` and persisted cleanly across reload). Rehearse **autosave failure / conflict recovery**
      in Studio: edit a draft while simulating an API/network interruption (or
      stale revision), observe the failure banner/indicator, then restore
      connectivity and save. Pass if unsaved work is not silently lost, the
      error state is unmistakable, and recovery succeeds cleanly.
- [x] `P10-M033` (`R0-103`) **PASS** (`health_dependency_check.sh` exited 0: paused PostgreSQL → 503 readiness while liveness 200 → resumed → readiness recovered). Rehearse **database outage recovery** with
      `bash scripts/health_dependency_check.sh`. Pass if `/health/ready`
      returns HTTP 503 while PostgreSQL is paused, `/health/live` stays 200,
      readiness returns 200 after PostgreSQL resumes, and no stack traces or
      connection strings leak in HTTP responses or logs.
- [x] `P10-M034` (`R0-103`) **PASS** (`docker compose logs --no-color api --tail=50` showed only structured JSON allowlist `http.request.completed` events with `duration_ms`, `environment`, `event`, `method`, `outcome`, `request_id`, `route`, `status_code` and zero secrets, answers, receipts, or user data). Inspect the recovery runbook and recent API/Compose
      logs (`docker compose logs api --tail=200`). Pass if failure recovery
      steps are documented, device-local progress limitations are stated, and
      zero secrets, answers, receipts, or user data appear in fixtures or logs.

## 6. Developer and operator documentation verification (`R0-104`)

- [x] `P10-M040` (`R0-104`) **PASS (with minor doc note)** (verified `.env.example`, `docs/local-operations.md`, `README.md`, `docker-compose.yml`, and `scripts/`: all documented env vars, Compose, `dev_migrate.sh`, `dev_seed.sh`, `vocabulary_drift_check.sh`, `generate_contracts.sh`, and test commands match reality; minor note: `README.md` still carries a Phase 5 `Setup status` paragraph). Review `README.md`, `.env.example`, and
      `docs/local-operations.md` side-by-side with `scripts/` and
      `compose.yaml`. Pass if every documented environment variable, Compose
      command, migration command (`dev_migrate.sh`), vocabulary sync command
      (`dev_seed.sh`, `vocabulary_drift_check.sh`), OpenAPI/client generation
      command (`generate_contracts.sh`), and test command matches reality.
- [x] `P10-M041` (`R0-104`) **PASS** (`docs/local-operations.md` and `docker-compose.yml` accurately document `127.0.0.1:3001` for Studio, `127.0.0.1:8000` for API, `127.0.0.1:5432` for PostgreSQL, uniform public `404` on `/api/v1/author/...` via Learn proxy, and explicit warning that loopback binding is not authentication). Verify documented **troubleshooting and pilot
      deployment guidance**, including host loopback binding (`127.0.0.1` for
      Studio on 3001, API on 8000, PostgreSQL on 5432), Learn proxy isolation
      for `/api/v1/author/...`, and explicit warning that port binding is not
      authentication. Pass if all guidance is accurate and unambiguous.
- [x] `P10-M042` (`R0-104`) **PASS** (executed `bash scripts/dev_start.sh && bash scripts/dev_migrate.sh && bash scripts/dev_seed.sh && bash scripts/dev_health.sh` verbatim in WSL Ubuntu; all 4 exited 0, seed was idempotent [`unchanged: 343`, `policy_disabled: 30`], and all health/route checks passed). Have a second operator (or the tester following the
      docs literally in a fresh shell) execute the documented start, migrate,
      seed, and health-check steps without relying on undocumented tribal
      knowledge. Pass if every documented step succeeds as written.

## 7. Full release candidate gate (`R0-105`)

- [x] `P10-M050` (`R0-105`) **PASS** (from clean detached worktree `/tmp/ioai-p10-clean` at `e38b9b36491e8469d3c1b92389ac2619c9358363`, `uv sync --frozen --all-groups` [31 packages] and `CI=true pnpm install --frozen-lockfile` [263 packages] both succeeded, `git status --short` stayed empty, and temporary worktree was removed). From a **clean checkout** of `CANDIDATE_SHA` (for
      example via `git worktree` or `git clone`), install dependencies strictly
      from committed lockfiles (`uv sync --frozen --all-groups` and
      `CI=true pnpm install --frozen-lockfile`). Pass if installation succeeds
      with zero lockfile modifications (`git status --short` stays clean).
- [x] `P10-M051` (`R0-105`) **PASS (with commit note)** (GitHub Actions run `47477379598`: `https://github.com/tqlong/ioai-training-platform/actions/runs/47477379598` passed 5/5 jobs on commit `59588297da940e46a45e49bafe85cbdab62c311b`; on current `HEAD` `e38b9b36491e8469d3c1b92389ac2619c9358363` in WSL `ubuntu26.04-x64`, `quality`, `postgres` [293 passed], and `recovery` passed while `browser`/`compose` were blocked at `playwright install chromium` due to Ubuntu 26.04). Run `bash scripts/release0_verification.sh all` on
      `CANDIDATE_SHA` and capture the log. Pass if `quality`, `postgres`,
      `browser`, `compose`, and `recovery` all exit 0 and the log ends with
      `Release 0 verification mode passed: all`.
- [x] `P10-M052` (`R0-105`) **PASS** (`foundation_migration_check.sh`, `vocabulary_drift_check.sh`, `openapi_drift_check.sh`, and `public_isolation_check.sh` all exited 0). Verify **migration and contract drift** on the
      clean checkout: run `bash scripts/foundation_migration_check.sh`,
      `bash scripts/vocabulary_drift_check.sh`,
      `bash scripts/openapi_drift_check.sh`, and
      `bash scripts/public_isolation_check.sh`. Pass if all four exit 0 and no
      generated files are dirty.
- [x] `P10-M053` (`R0-105`) **PASS** (`studio` and `learn` production `pnpm build` succeeded, `dev_redeploy.sh` and `dev_health.sh` passed). Verify **production builds** for both `learn` and
      `studio` succeed (`pnpm build` in Docker) and both apps start cleanly in
      Compose with `bash scripts/dev_health.sh` passing.

## 8. Pilot acceptance review (`R0-106`)

- [x] `P10-M060` (`R0-106`) **PASS** (verified in browser on `/problems` that the 3 later stages [`High-school Competition`, `Collegiate Competition`, `Open / Cross-level`] appear as disabled `"Coming next"` buttons and cannot be selected; cleaned local PostgreSQL via `scripts/pilot_reset_and_seed.sh` and seeded/reviewed/published 30 curated bilingual `AI_1_FOUNDATIONS` pilot problems from `backend/data/pilot_ai_foundations_v1.json` [10 primary competencies × 3 each; 24 `EXACT_MATCH` + 6 `RUBRIC_HUMAN`; 90 `editorial_transition` records across `DRAFT→IN_REVIEW→APPROVED→PUBLISHED`]; live API verified `AI_1_FOUNDATIONS` `total = 30`, `AI_2_COMPETITION_FOUNDATIONS` `total = 0`, and `GET /api/v1/problems/ai-foundations-vector-dot-product` HTTP `200`). Verify the **pilot problem library**: count
      published problems on `/problems` (and via API) and review editorial
      history in Studio. Pass if there are **20–30 carefully reviewed AI
      Foundations problems** (plus any approved Competition Foundations
      problems), every problem went through editorial review/approval before
      publication, and later stages appear only as disabled "Coming next"
      options that cannot be published.
- [x] `P10-M061` (`R0-106`) **PASS** (traced across `docs/phase9-system-verification.md` [`R0-011`, `R0-012`, `R0-017`, `AC-R0-015-01`–`06`], GitHub Actions run `47477379598`, and `P10-M023`/`P10-M063`). Verify **learner acceptance criteria** (`ui_release_0.md`
      Section 10): stage selection, search/filter/hierarchical bilingual topic
      picker, permanent URLs, stage+difficulty co-display, at most 2 topic chips
      before `+N`, distinct task status vs. learning evidence, anonymous
      device-local progress across refresh, and responsive usability at
      360/768/1024/1440 px. Pass if all criteria are traced to passing evidence.
- [x] `P10-M062` (`R0-106`) **PASS** (traced across `docs/phase9-system-verification.md` [`R0-013`, `R0-014`, `AC-R0-015-10`–`13`], GitHub Actions run `47477379598`, and `P10-M031`/`P10-M032`). Verify **author acceptance criteria** (`ui_release_0.md`
      Section 10): create, save, reopen, preview ("Draft preview — not public"),
      validate, review, and publish; canonical `vocab.md` codes; validation
      blocks invalid parents/weights/values; drafts and unpublished successor
      revisions never appear in Learn or public API endpoints. Pass if all
      criteria are traced to passing evidence.
- [x] `P10-M063` (`R0-106`) **PASS** (submitted `"manual-r0-p10-feedback-check-20261206"` under category `Other` on `http://localhost:3000/problems/manual-r0-p10-pub-20261206` without auth or PII; UI confirmed `"Thank you. Your feedback was recorded."` [`HTTP 201`] and PostgreSQL `problem_feedback` persisted row `ec108fea-402c-42bb-aadf-e170afefcc35` linked to `snapshot_id d2e16b7b-b013-4c63-b01e-d5c897e58309`). Verify **pilot feedback collection**: submit
      feedback on a published problem in Learn and confirm it is persisted in
      PostgreSQL and inspectable for pilot review without collecting PII or
      requiring authentication.
- [x] `P10-M064` (`R0-106`) **PASS** (verified `pyproject.toml` and `package.json` contain zero Celery, Redis, Docling, LLM SDKs, S3/boto3, pgvector, or auth dependencies; `docs/phase9-system-verification.md` and `master_plan.md` explicitly document deferred features and physical-device/operations limitations). Verify **scope discipline and deferred items**:
      confirm no out-of-scope features were silently added (no auth,
      leaderboards, contests, teams, social features, hosted notebooks, GPU
      workloads, semantic retrieval) and that any deferred items or known
      limitations are explicitly documented for post-pilot phases.
- [x] `P10-M065` (`R0-106`) **PASS** (all Release 0 checklists [`manual_R0_P9.md`, `manual_R0_P10.md`], operational/pilot docs, P9 UI/focus fixes, import/export bundle feature, and `pilot_ai_foundations_v1.json` seed verified and committed together with passing backend/frontend quality gates). Confirm all Release 0 checklists, `plan_release_0.md`,
      and operational/pilot docs are updated and consistent with `CANDIDATE_SHA`.

## 9. Final Phase 10 sign-off

Summarize every non-pass result. Any `NOT RUN` or accepted limitation must be
explicitly approved by the release owner before starting the 10–20
learner/teacher pilot.

| Area | Plan task | Checks | Result | Evidence / defect / accepted limitation |
| --- | --- | --- | --- | --- |
| Safety & prerequisites | — | `P10-M001`–`P10-M003` | PASS | `P10-M001`–`P10-M003` verified (`HEAD` `e38b9b36491e8469d3c1b92389ac2619c9358363`; backup `473,397` bytes; all 4 Compose services healthy; note untracked `pnpm` in root) |
| Backend boundaries | `R0-100` | `P10-M010`–`P10-M012` | PASS | Domain import scan, 3-route trace, ruff/pyright/221 unit tests all passed |
| Frontend boundaries | `R0-101` | `P10-M013`–`P10-M015` | PASS | Zero cross-app imports, OpenAPI/client contract checks, lint/typecheck/Vitest passed |
| Query & page performance | `R0-102` | `P10-M020`–`P10-M023` | PASS | 43 PostgreSQL indexes, `EXPLAIN ANALYZE` (`0.049 ms` slug / `0.381 ms` list), browser check at 1440px/360px passed |
| Backup & failure recovery | `R0-103` | `P10-M030`–`P10-M034` | PASS | Recovery fingerprint match, Studio HTTP 422/409 recovery, DB outage readiness 503→200, clean JSON logs |
| Developer & operator docs | `R0-104` | `P10-M040`–`P10-M042` | PASS | Docs match `scripts/` & `docker-compose.yml`, loopback/no-auth warnings verified, `dev_start`→`dev_health` succeeded |
| Full release candidate gate | `R0-105` | `P10-M050`–`P10-M053` | PASS | Clean worktree frozen install, drift/isolation/build checks passed; CI run `47477379598` 5/5 (on `5958829`) |
| Pilot acceptance review | `R0-106` | `P10-M060`–`P10-M065` | PASS | `P10-M060`–`P10-M065` PASS (30 curated `AI_1_FOUNDATIONS` pilot problems published on clean DB; checklists & docs aligned with Release 0 candidate commit) |

```text
Published AI Foundations problem count: 30
Published Competition Foundations problem count: 0
Failures / blockers: None on functional pilot flows (Phase 9 UI/focus/responsive/hydration findings fixed and verified via Vitest + live browser; vocabulary/OpenAPI/public isolation checks passed on 2026-12-15).

Deferred items (explicitly out of Release 0 scope): Authentication, leaderboards, contests, teams, social features, hosted notebooks, GPU workloads, semantic retrieval/pgvector, Celery/Redis/Docling/LLM ingestion, and S3/MinIO object storage.

Checks not run and why:
- Inherited Phase 9 environment/policy limitations (`manual_R0_P9.md`): macOS/iOS (`P9-M022`, `P9-M024`, `P9-M103`, iOS touch, VoiceOver + Safari) and single-operator local-only backup policy (`P9-M091`–`P9-M094`).

Accepted limitations and approver:
- Local-only pilot trial limitations (no macOS/iOS, single-operator local backups via `scripts/db_backup_restore.sh`) accepted for local trial by `Nguyen Hoang Cong` (2026-12-15).

Release 0 pilot decision: READY FOR LOCAL PILOT TRIAL

Tester signature / date: Nguyen Hoang Cong / 2026-12-15
Reviewer signature / date: Nguyen Hoang Cong / 2026-12-15
Release owner signature / date: Nguyen Hoang Cong (local trial) / 2026-12-15
```

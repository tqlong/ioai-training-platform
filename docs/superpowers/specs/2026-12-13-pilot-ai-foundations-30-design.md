# Design Spec: 30 Curated AI Foundations Pilot Problems (`P10-M060`)

## Intent & Goal
Replace the 308+ E2E/sample fixture rows in local PostgreSQL with a curated, pedagogically coherent library of **30 bilingual (EN + VI) `AI_1_FOUNDATIONS` pilot problems** (`P10-M060` in `manual_R0_P10.md`). Every problem must strictly conform to `vocab.md`, `master_plan.md`, and `Release0AvailabilityPolicy`, and pass through the real editorial workflow (`DRAFT → IN_REVIEW → APPROVED → PUBLISHED`) onto a clean pilot database.

## Approaches Considered
1. **Approach A (Chosen): Versioned `ImportProblemBundle` v1.0 JSON + Idempotent Seeding/Reset Scripts + Automated Tests**
   - Store the 30 curated problems in `backend/data/pilot_ai_foundations_v1.json` using the canonical `ImportProblemBundle` v1.0 schema.
   - Provide `backend/scripts/seed_pilot_problems.py` (calling `ImportProblemBundle`, `SubmitForReview`, `ApproveRevision`, `PublishRevision`) and `scripts/pilot_reset_and_seed.sh` (backup → migrate → sync vocabulary → truncate problem/attempt/feedback tables → seed & publish 30 problems).
   - Keep `scripts/dev_seed.sh` unchanged (vocabulary-only) so CI, migration checks, and `_test` PostgreSQL integration tests remain completely isolated.
   - *Trade-off*: Small dedicated script to maintain, but deterministic, repeatable in one command, and verifiable by unit and integration tests.
2. **Approach B: Manual Studio Import & Click-through**
   - Export/create JSON and manually import, submit, approve, and publish 30 times in Studio UI.
   - *Trade-off*: Error-prone, slow to repeat after E2E test runs.
3. **Rejected: Alembic Data Migration**
   - Embedding pilot problems in Alembic migrations would pollute `_test` databases and break clean migration/isolation tests.

## Scoring & Task-Type Split (Release 0 Constraint)
- Release 0 does not include a `code_evaluator` (`AssessSubmission(..., code_evaluator=None)` in `backend/src/ioai/entrypoints/api/factory.py`).
- Therefore, **zero** problems use `UNIT_TESTS` or `PARTIAL_TESTS`.
- **24 auto-scored problems** (`EXACT_MATCH`, weight `1.0`, `pass_threshold: 1.0`):
  - `11 QUIZ_SINGLE`, `6 QUIZ_MULTIPLE`, `7 NUMERIC_ANSWER`.
- **6 human-assessed problems** (`RUBRIC_HUMAN`, weight `1.0`, `pass_threshold: 0.7`, structured bilingual `HumanRubric`):
  - `3 SHORT_ANSWER`, `3 CODE_FUNCTION` (with `BROWSER` compute tier and reference `public_tests`/`hidden_tests` for reviewer evaluation).

## Curriculum Matrix (5 Tracks × 6 Problems = 30)
10 primary competencies × 3 problems each (`AI_1_FOUNDATIONS`, difficulty: 8 `INTRODUCTORY`, 11 `EASY`, 9 `MEDIUM`, 2 `HARD`), connected via DAG `prerequisites` so `RecommendNextProblem` guides learners sequentially:
1. **Track 1 — Mathematical Foundations for AI**: `MATH_LINEAR_ALGEBRA` (3), `MATH_PROBABILITY` (3)
2. **Track 2 — Python & Data Foundations**: `PROG_PYTHON` (3), `DATA_CLEANING` (3)
3. **Track 3 — Core Machine Learning**: `ML_REGRESSION` (3), `ML_CLASSIFICATION` (3)
4. **Track 4 — Model Evaluation & Validation**: `EVAL_METRICS` (3), `EVAL_VALIDATION` (3)
5. **Track 5 — Neural Networks & Responsible AI**: `DL_NEURAL_NETWORKS` (3), `RAI_FAIRNESS_BIAS` (3)

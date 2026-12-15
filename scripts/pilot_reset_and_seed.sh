#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

skip_backup=0
for arg in "$@"; do
  case "$arg" in
    --skip-backup) skip_backup=1 ;;
    *)
      printf 'Usage: pilot_reset_and_seed.sh [--skip-backup]\n' >&2
      exit 2
      ;;
  esac
done

if [[ "$skip_backup" == 0 ]]; then
  mkdir -p backups
  backup_path="backups/pre-pilot-reset-$(date +%Y%m%d-%H%M%S).dump"
  printf 'Creating pre-reset database backup at %s\n' "$backup_path"
  bash scripts/db_backup_restore.sh backup "$backup_path"
fi

printf 'Running migrations and canonical vocabulary sync\n'
bash scripts/dev_migrate.sh
bash scripts/dev_seed.sh

printf 'Resetting problem tables and seeding 30 curated AI Foundations pilot problems\n'
docker compose run --rm api bash -lc \
  "uv sync --frozen --only-group backend && PYTHONPATH=/app/backend/src uv run --frozen --no-sync python backend/scripts/seed_pilot_problems.py --reset --confirm-reset"

if curl -fsS "http://127.0.0.1:8000/health/ready" >/dev/null 2>&1; then
  total=$(curl -fsS "http://127.0.0.1:8000/api/v1/problems?stage=AI_1_FOUNDATIONS&page_size=50" | python3 -c "import json, sys; print(json.load(sys.stdin)['total'])")
  printf 'Verified live API AI_1_FOUNDATIONS published count: %s\n' "$total"
  if [[ "$total" != "30" ]]; then
    printf 'Expected 30 published AI_1_FOUNDATIONS problems, got %s\n' "$total" >&2
    exit 1
  fi
fi

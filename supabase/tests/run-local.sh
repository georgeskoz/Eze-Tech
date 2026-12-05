#!/usr/bin/env bash
# Applies all migrations + seed to throwaway local databases (Postgres with PostGIS + pgvector) and runs
# 1) the SQL dispatch tests and 2) the TypeScript dispatch integration tests.
# Usage: DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm db:test
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BASE_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/postgres}"
DBS=()
cleanup() { for d in "${DBS[@]}"; do psql "$BASE_URL" -qc "drop database if exists $d" >/dev/null; done; }
trap cleanup EXIT

fresh_db() {
  local name="eze_test_$$_$1"
  psql "$BASE_URL" -qc "create database $name" >/dev/null
  DBS+=("$name")
  local url="${BASE_URL%/*}/$name"
  psql "$url" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/supabase_shim.sql"
  for f in "$ROOT"/supabase/migrations/*.sql; do psql "$url" -q -v ON_ERROR_STOP=1 -f "$f"; done
  psql "$url" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/seed.sql"
  echo "$url"
}

SQL_URL="$(fresh_db sql)"
psql "$SQL_URL" -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/dispatch_test.sql" 2>&1 | grep -E 'PASSED|ERROR'

TS_URL="$(fresh_db ts)"
TEST_DATABASE_URL="$TS_URL" pnpm --dir "$ROOT" --filter @eze/db test

API_URL="$(fresh_db api)"
TEST_DATABASE_URL="$API_URL" pnpm --dir "$ROOT" --filter @eze/api test

WORKER_URL="$(fresh_db worker)"
TEST_DATABASE_URL="$WORKER_URL" pnpm --dir "$ROOT" --filter @eze/dispatch-worker test

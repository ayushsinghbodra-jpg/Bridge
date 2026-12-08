#!/usr/bin/env bash
# Runs migrations and the server integration/e2e suites against a disposable
# Postgres (docker-compose.test.yml). Set KEEP_SERVICES=1 to leave it running.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE="docker compose -f infrastructure/docker/docker-compose.test.yml"
export TEST_DATABASE_URL="${TEST_DATABASE_URL:-postgresql://bridge:bridge_test@localhost:5433/bridge_test}"

if [ -z "${SKIP_COMPOSE:-}" ]; then
  $COMPOSE up -d --wait
  [ -n "${KEEP_SERVICES:-}" ] || trap '$COMPOSE down -v' EXIT
fi

DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy --schema apps/server/prisma/schema.prisma
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate status --schema apps/server/prisma/schema.prisma
npm run test:e2e --workspace=@bridge/server

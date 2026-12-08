# Bridge hardening baseline — 2026-12-01

No application source changes had been made when these checks ran.

## Existing working tree

`apps/server/tsconfig.json` already had an uncommitted `ignoreDeprecations: "6.0"` addition. It is preserved and excluded from this work's commits.

## Dependency installation and environment

- Node v20.18.0; npm 10.8.2.
- `npm ci --ignore-scripts --offline`: failed ENOTCACHED for undefsafe.
- `npm ci --ignore-scripts --cache /tmp/bridge-npm-cache --fetch-retries=0 --fetch-timeout=20000`: registry DNS EAI_AGAIN; npm also reported “Exit handler never called”.
- `npm ci --ignore-scripts --prefer-offline --fetch-retries=0 --fetch-timeout=15000 --logs-dir=/tmp/bridge-npm-logs`: same environment failure. npm's reported exit code 0 was not a successful install.
- npm ci removed the previous ignored node_modules before failing; the remaining installation is incomplete. No lockfile was changed. A successful npm ci is required to restore dependencies.
- `docker info`: permission denied opening /var/run/docker.sock. No local psql/postgres executable found.

## Baseline commands

| Command | Result |
| --- | --- |
| npm run build | exit 127: turbo not found |
| npm run type-check | exit 127: turbo not found |
| npm run lint | exit 127: turbo not found |
| npm run test | exit 127: turbo not found |
| node node_modules/jest/bin/jest.js --config apps/server/jest.config.ts --runInBand | 15 suites failed to load; 0 tests ran; missing Nest dependencies and Prisma client |

Logs were captured under /tmp/bridge-baseline-*.log. These are environment-blocked results, not evidence of failing application assertions. No passing baseline can be claimed. No pre-existing test has been removed or relaxed.

## Scope gate

Phase 1 must be verified before Phase 2 starts. Regression tests and security changes can be prepared, but unexecuted database/socket integration checks must remain explicitly unverified. Nothing is pushed.

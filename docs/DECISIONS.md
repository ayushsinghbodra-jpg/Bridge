# Hardening decisions

## Channel visibility and roles

The existing schema has server membership and fixed roles (OWNER, ADMIN, MODERATOR, MEMBER), but no channel permission overrides. All current server members may view its channels. Socket room access uses that same rule as HTTP message history. This pass does not invent a channel ACL system. Message edits require current membership and authorship; deletes require current membership and either authorship or a moderator/admin/owner role.

## Voice device ownership

A user may have multiple chat/DM connections, but only one device owns their voice participation. Joining voice on another device moves participation and removes the previous device from its voice room. Only the owning connection may change voice state or signal peers. Closing an unrelated tab must not disconnect the voice owner. Browser audio remains Phase 6 work.

## Revocation scope

The access invalidation bus and gateway connection/voice registries are single-process. Membership leave, kick, server deletion, ownership changes, and DM participant removal await local room eviction before acknowledging success. Joining and eviction serialize per user to prevent a delayed room join undoing eviction. Multi-instance deployment is not supported by this change; Phase 7 requires distributed state and revocation.

## Verification boundary

The offline regression harness executes production handlers with real shared Zod schemas and explicit framework/transport/persistence test doubles. It does not validate Nest dependency injection, actual Socket.IO delivery, Prisma SQL, or PostgreSQL transactions. The normal Jest and database/socket integration suites remain required. A successful offline check never marks an entire phase complete.

## Production-readiness program, Phase 1 (2026-12-08)

**TypeScript deprecation flag.** TypeScript 5.9 is installed, so `ignoreDeprecations: "6.0"` is invalid (TS5103). The workspace base config keeps `"5.0"`; the per-app `"6.0"` overrides were removed. Revisit when upgrading to TypeScript 6.

**Linting.** ESLint 9 flat config at the repository root (`eslint.config.mjs`) applies to every workspace. `no-explicit-any` is a warning, not an error, so existing code is visible but does not block CI; ratchet to error once the count reaches zero. lint-staged fails commits on errors only, and runs with `--no-stash` so it never stashes a developer's unstaged work.

**Socket authentication.** Both gateways authenticate in Socket.IO namespace middleware rather than `handleConnection`. A socket now only reaches `connect` once it is registered; failures are `connect_error`.

**Integration test database.** `TEST_DATABASE_URL` selects the database (default: `docker-compose.test.yml` Postgres on host port 5433, Redis on 6380, chosen to avoid colliding with other local services on 5432/6379). The suites TRUNCATE tables, so any database whose name does not end in `_test` is refused.

**Migrations.** `20261201000000_restore_missing_schema_history` repairs objects (reply_to_id, pinned_messages, custom_emojis, audit_logs) that were added to `schema.prisma` without migrations. Verified: all six migrations apply to an empty database and `prisma migrate diff` against `schema.prisma` reports no difference. A development database that already has those objects (created with `db push`) will fail on that migration; mark it applied instead with `npx prisma migrate resolve --applied 20261201000000_restore_missing_schema_history`.

**Environment validation.** The API validates its environment at boot with `serverEnvSchema` from `@bridge/config`. Prisma's client also loads `apps/server/.env` on import, so a local `.env` is visible to the process even from another working directory. Secret hardening (removing fallbacks, renaming to `JWT_ACCESS_SECRET`) is Phase 2.

**Placeholder apps.** `apps/admin` had no source and `apps/worker` has none yet. Admin gets a minimal shell stating it is unimplemented so the workspace builds. Worker's lint/build are no-ops until Phase 3 implements it.

**Line endings.** The repository is predominantly CRLF. Edits must preserve existing line endings; a `.gitattributes` normalization was not introduced because it would rewrite most files.

**Audit in CI.** `npm audit` runs but is non-blocking until Phase 2 triages high/critical findings.

# Bridge hardening report — updated 2026-12-04

**The complete seven-phase request is not finished. Phase 1 changes are prepared and locally committed, with limited verification. Phase 1 has not passed its integration gate; Later-phase feature completion remains pending; the 2026-12-04 homepage navigation fix is recorded separately below. Nothing was pushed.**

The user's existing `apps/server/tsconfig.json` change remains uncommitted and untouched. No dependencies were added or dependency versions changed. New scripts use the existing TypeScript dependency, real Zod schemas and Node's test runner. No supplied password was used or placed in files.

**Evidence and verification limits**

See [BASELINE.md](BASELINE.md) for checks before application changes. The full-workspace failure rows below are historical checks from the incomplete installation; dependency availability subsequently changed. The 2026-12-04 login follow-up records the newer focused tests and current startup blockers separately. The baseline dependency installation failed, so there is no passing full-application baseline against which to claim an application-wide improvement.

| Command/check | Actual result | Evidence |
| --- | --- | --- |
| `npm run test:security-unit` | PASS: 51 tests, 0 failures | [Output](verification/phase1-unit-after.txt), [test source](../scripts/security-regression.test.cjs) |
| Frontend services and auth forms: Jest, `--runInBand` | PASS: 17 tests in 2 suites | [Before new error handling](verification/login-before.txt), [after](verification/login-after.txt) |
| `npm run test:startup` | PASS: 4 model-presence guard tests | [Output](verification/startup-guard-tests.txt) |
| `npm run test:workspace` | PASS: 2 workspace/root and selected runtime dependency checks | [Before](verification/workspace-before.txt), [after](verification/workspace-after.txt) |
| `npm run test:local-ports` | PASS: 5 static configuration checks; 3 failed before the port fix | [Before](verification/local-ports-before.txt), [after](verification/local-ports-after.txt), [test source](../scripts/local-ports.test.cjs) |
| `npm run test:homepage` | PASS: 2 React SSR checks; both failed against the placeholder homepage | [Before](verification/homepage-before.txt), [after](verification/homepage-after.txt), [test source](../scripts/homepage-regression.test.cjs) |
| `npm run check:shared-types` | PASS: production shared types in isolation | [Output](verification/shared-types.txt), [checker](../scripts/check-shared-types.cjs) |
| TypeScript `transpileModule` syntax diagnostics on changed `.ts` files | 0 diagnostics across 26 files; **not** a type check | [Output](verification/syntax.txt) |
| `npm run build` | FAIL, exit 1: missing dependency type definitions, first failed workspace `@bridge/config` | [Output](verification/build.txt) |
| `npm run type-check` | FAIL, exit 2: missing dependency type definitions, failed workspace `@bridge/logger` | [Output](verification/full-type-check.txt) |
| `npm run lint` | FAIL, exit 127: ESLint unavailable | [Output](verification/lint.txt) |
| `npm run test` | FAIL, exit 1: frontend Jest configuration cannot resolve `next/jest` | [Output](verification/full-test.txt) |
| Normal Jest gateway regression suite, `--runInBand` | FAIL to load: missing Nest/Socket.IO dependencies and generated Prisma types; 0 tests executed | [Output](verification/normal-gateway-suite.txt) |
| Real socket/DB suites, `--runInBand` | 2 suites failed to load, 0 tests executed: missing `@nestjs/throttler` | [Output](verification/integration-suites.txt) |
| Empty-database migration application and Prisma schema diff | NOT RUN: no usable PostgreSQL or Docker access, incomplete Prisma installation | See migration status below |
| Browser E2E, cross-network audio, load tests | NOT RUN | Later phases not implemented |

The offline harness executes production handler/service bodies with explicit framework, transport and persistence test doubles. It uses the actual shared Zod schemas. It does not prove Nest DI/decorators, real room delivery, SQL correctness, PostgreSQL concurrency or rollback. The isolated shared-type check excludes app wiring, tests and unrelated automatic type packages. Neither passing check makes the full application verified.

Recorded failing-before checks:

- [Original security checks](verification/security-before.txt): 19 checks, 16 failures and 3 passes against baseline source. These expose unauthorized joins/typing/voice, forged-channel routing, removed-author mutations, private direct joining and DM typing. The comparison uses baseline source snapshots, not the current implementation.
- [Message consistency checks before the fix](verification/consistency-before.txt): 23 checks, 4 failures covering required mention rollback, transaction propagation, optional analytics failure and edit reconciliation.
- [Invite check before the fix](verification/invite-before.txt): 24 checks, 1 failure for two claimants taking the last use. This is a persistence-double check, not a real database concurrency measurement.
- [Pins checks before the fix](verification/pins-before.txt): 51 checks, 4 failures and 47 passes. New cases confirm the pre-existing scalar/relation mismatch and prevent cross-channel unpinning; all 51 isolated checks now pass.
- [Cursor checks before the fix](verification/cursor-before.txt): 47 checks, 15 failures and 32 passes. Missing, foreign-scope and valid scoped anchors are exercised across all five paginated resources; all 47 checks now pass with the same framework/persistence isolation limits.
- [DM eviction before the fix](verification/dm-eviction-before.txt): 27 checks, 1 failure for removed participants retaining their subscription.

**Status definitions**

“Partly done” means implementation or existing support is present but the requested acceptance evidence or some requested behavior is still missing. “Not done” means the requested completion work was not implemented/verified in this pass. Existing backend modules alone are not counted as complete frontend features. No phase is marked Done based only on mocks or source inspection.

**Phase 1: security and permissions**

| Item | Status | Implemented and remaining evidence |
| --- | --- | --- |
| 1.1 Channel subscription, typing, voice state, screen sharing and signaling permissions | Partly done | Current-membership checks added to chat/voice events; shared schemas validate payloads; voice requires a VOICE channel. Signaling requires authorized sender/target in the same voice room, with the sending device owning its participation. Edit/delete broadcasts use the stored message channel. Leave/kick, server deletion, ownership transfer and DM participant removal await local eviction. Tests: `nonmember cannot subscribe to text messages`, `nonmember cannot inject typing`, `nonmember cannot join voice`, `nonmember cannot inspect voice state`, `nonmember cannot send screen-share notifications`, `editing routes to the stored channel, not a forged channel ID`, voice peer/device tests, revocation tests. **Real socket delivery and removal tests are written but could not execute.** |
| 1.1 Existing channel-view permission model | Partly done | Schema has membership and fixed roles, with no channel overrides. The socket rule now matches HTTP history: current members may view server channels. A new channel ACL feature was not invented. See [DECISIONS.md](DECISIONS.md). |
| 1.2 Membership on edit/delete and moderator deletion | Partly done | Removed authors are rejected; current owners/admins/moderators may delete another member's message. Offline tests: `removed authors cannot edit old messages`, `removed authors cannot delete old messages`, `current moderators may delete another member's message`, `ordinary members cannot delete another member's message`. Normal Jest/application verification blocked. |
| 1.3 Socket and pagination validation | Partly done | All registered chat/DM payloads use shared Zod schemas: CUID shape, bounded content and WebRTC data. Pagination accepts integer sizes 1–100 and CUID-shaped cursors; pins/audit retain their previous default of 20. Test: `socket schemas bound content, IDs, descriptions and pagination`. **Cursor existence and channel/conversation/pin/audit/public-discovery scope are checked in services. HTTP pipe wiring and complete malformed-input integration tests remain unverified.** |
| 1.4 Atomic invite claims | Partly done | A conditional parameterized PostgreSQL UPDATE checks live expiry and remaining uses inside the same transaction as membership creation. Offline last-use test passes. Real concurrent-claim and membership-failure rollback tests are in [phase1-consistency.e2e-spec.ts](../apps/server/test/integration/phase1-consistency.e2e-spec.ts), but did not execute. |
| 1.5 Message/mention consistency | Partly done | Message creation and required mention resolution/writes share a Prisma transaction. Edits replace mentions in that transaction. Send analytics failures are logged without failing an already committed send. Four focused before/after tests pass. Real rollback/edit-reconciliation tests are prepared but did not execute. No notification feature was added. |
| Additional pins relation and unpin scope defects | Partly done | Source inspection confirmed Prisma declares the `pinnedBy` scalar and `pinnedByUser` relation, while the old include/mapper treated the scalar as a relation. The internal mapping is corrected and the public `pinnedBy` user response is preserved. Unpinning now loads the stored pin, checks its channel, then deletes that authorized record by ID. Four isolated regressions pass; normal Jest pins suite cannot load due to missing Nest dependencies ([output](verification/pins-jest-blocked.txt)). Real roundtrip and cross-server tests are prepared but unexecuted. |
| Additional confirmed private-server join bypass | Partly done | Direct membership joining now rejects private servers; authorized invitation joining remains available. Existing private-server fixtures now use invitations without removing their assertions. Offline regression passes. Real integration run blocked. |

Relevant code: [chat gateway](../apps/server/src/message/message/chat.gateway.ts), [DM gateway](../apps/server/src/dm/dm/dm.gateway.ts), [message service](../apps/server/src/message/message/message.service.ts), [mention service](../apps/server/src/mentions/mention.service.ts), [invite service](../apps/server/src/server/invite.service.ts), [payload schemas](../packages/types/src/socket.ts).

Required integration tests prepared:

- `rejects outsider subscriptions, typing, voice and signaling`.
- `evicts both member tabs on kick and stops live delivery`.
- `allows exactly one concurrent claimant of a single-use invitation`.
- `rolls back a claimed use if membership creation fails`.
- `does not persist a message when required mention processing fails`.
- `reconciles edited mentions and rolls back both edits and mentions on failure`.
- `supports reply, pin, emoji and audit objects restored to migration history`.
- `rejects missing and foreign channel-history cursors`.
- `rejects a DM-history cursor belonging to another conversation`.
- `rejects private servers as public-discovery pagination anchors`.
- `pins and unpins with the declared Prisma user relation and the public user response`.
- `cannot use moderator rights in one channel to unpin from another server`.

**Migrations**

Status: **Partly done; application and schema equivalence unverified.** No `schema.prisma` change was needed for this pass. Inspection found pre-existing missing migration objects: `messages.reply_to_id`, its index/foreign key, `pinned_messages`, `custom_emojis`, `audit_logs`, and the `AuditAction` enum. An [additive repair migration](../apps/server/prisma/migrations/20261201000000_restore_missing_schema_history/migration.sql) is prepared with an explicit transaction. It contains no drops or data deletion and has not been executed.

First apply the complete history to a newly created disposable database, then require an empty Prisma diff against `schema.prisma`. Do not apply the repair blindly to an existing database: objects created previously through schema push or manual SQL may already exist. Existing data/schema state must be inspected before resolving such drift. No existing database was reset, truncated or migrated during this pass.

**Phase 2: reliable messaging**

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| 2.1 Shared HTTP/socket publish workflow for create/edit/delete | Not done | HTTP broadcast gap remains; no shared publishing workflow added. |
| 2.2 Client message IDs and backend idempotency | Not done | No author/channel/client-ID uniqueness migration or retry workflow added. |
| 2.3 Sending/sent/failed UI, Retry and Discard | Not done | Message UI unchanged. |
| 2.4 Per-channel state, stale fetch protection, edit/delete listeners, stable ordering | Not done | `apps/web` unchanged; original message store/hook behavior remains. |
| 2.5 Re-authentication, room rejoin and missed-history recovery for chat/DM | Not done | No recovery protocol or reconnect E2E implemented. |
| 2.4b Multiple tabs/devices | Partly done | Both gateways now maintain sets of connections; disconnect removes only that connection. Offline revocation test covers the remaining tab. Voice policy is documented as one active device per user. Real two-tab delivery and voice device-transfer integration checks remain unverified. |

**Phase 3: connect backend features to UI**

The feature completion items below remain **Not done in this pass**. Following a separate report of missing account creation, the placeholder homepage was replaced with explicit Create account (`/register`) and Sign in (`/login`) links. The existing registration form already contains Password and Confirm Password inputs. Two real React server-render tests cover navigation; browser/API registration has not been verified. Existing backend support remains insufficient evidence of working browser flows.

| Item | Status | Remaining work |
| --- | --- | --- |
| Replies | Not done | Action, quote preview, cancel, jump to original and live integration. |
| Edit/delete | Not done | Inline editor, confirmation, permission-aware controls and live state. Backend permission changes are reported under 1.2. |
| Reactions | Not done | Picker, counts, toggles and live updates. |
| Mentions | Not done | Member autocomplete and highlighting. Transactional backend reconciliation is reported under 1.5. |
| Pins | Not done | Pin/unpin UI and pinned-message panel. |
| Custom emojis | Not done | Real upload/manage flow and picker. |
| Admin audit viewer | Not done | Actor/action/target display and filtering. |
| Profile settings | Not done | The placeholder Save still does not persist the profile. |
| Direct/group DM UI | Not done | Sidebar, start DM, groups, `/dm` frontend connection, typing, receipts and unread counts. |
| Friends, if time allows | Not done | No friends feature is claimed from the schema alone. |
| Server/channel/member/role management | Not done | Existing partial management UI unchanged; requested management flows not completed. |
| Browser E2E registration → invite → chat actions → DM → reconnect | Not done | Playwright was not added and the requested browser flow was not run. |

**2026-12-04 homepage fix**

Confirmed the root page only rendered “Bridge Home” and offered no way to reach registration. Added clear account creation and sign-in links, preserving the existing registration/login routes and password form. `npm run test:homepage` renders the actual TSX component using React SSR: 2 failures before, 2 passes after. This does not start the application or verify signup against the backend. No dependencies added and nothing pushed.

**2026-12-04 Grafana port conflict**

The user confirmed `http://localhost:3001/login` displays Grafana. Bridge previously used that frontend port. Configured frontend development/start/preview and the Docker host mapping to 3101, aligned HTTP and both socket default origins, and updated the existing local frontend-origin env settings and sample. The API remains configured for 3000. Local startup instructions are in README. Five configuration checks pass (3 failures before), and the 51 isolated security checks still pass. A new frontend start attempt uses `next dev -p 3101` but exits 127 because Next is unavailable. Bridge has not been started, and availability of host port 3101 has not been verified. No Grafana process was stopped.

**2026-12-04 login/startup follow-up**

The user confirmed the new connection-error message, then supplied terminal logs: an `npm ci` failed with ENOTEMPTY before backend startup; other runs succeeded, while an active frontend subsequently lost `debug`, `engine.io-client` and Next resolution. Repeated installs while development processes run explain the disappearing dependencies. npm documents that `npm ci` removes an existing dependency tree before installing ([npm documentation](https://docs.npmjs.com/cli/v10/commands/npm-ci/)). No direct `debug`/`engine.io-client` dependency or forced audit fix was added.

Changes prepared:

- API fetch failures now produce a specific connection error. Unexpected HTML and invalid JSON produce response errors, while real 401/validation messages remain visible. Abort and 204 behavior have regression checks. Login errors are accessible alerts, and failed login does not navigate to the dashboard.
- Confirmed stale shared-package exports caused backend TS2305 errors. The tracked shared-types config used `ignoreDeprecations: "6.0"` with installed TypeScript 5.9.3; a real build failed TS5103 before changing that package setting to `5.0`. Its build then succeeded and the new schemas exported correctly.
- Backend `predev` now generates Prisma Client, checks that all schema model names exist, and builds shared packages before starting Nest. The model-presence check is not a database/schema equivalence check. The user's separate existing server tsconfig change was preserved.
- The installed Prisma Client was a placeholder with zero generated models. Generation attempts here exited without a usable client; the new guard correctly rejects that state. The latest backend preparation check remains a failure, not a successful API start ([output](verification/login-backend-preparation.txt)). No migration, reset, account creation or password change was executed.
- Turbopack now uses the explicit Bridge monorepo root, matching the existing tracing root, as supported by [Next.js documentation](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopack#root-directory). Static root and selected dependency resolution checks pass; this is not a successful browser/bundler run.

Verification: the initial frontend regression run had 5 failing checks out of 14. After the changes, 17 tests pass in the real frontend Jest/React environment, including three further compatibility checks. Four model guard tests and two workspace configuration/resolution tests pass. A shared dependency build succeeded. Dependency links disappeared again while another install was running; coordinated startup needs one completed install with both dev servers stopped.

**Login is not yet verified end to end.** Wait for a single successful install, then start only the backend and require its ready message before starting the frontend in another terminal. Do not run an installer in that second terminal. The requested user-side backend output is still needed after the installation stabilizes.

**Phase 4: auth and account recovery**

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| Configured SMTP/local development transport and reset pages | Not done | Auth/frontend paths unchanged. Existing token generation does not send mail. |
| Hash refresh and reset tokens | Not done | No auth storage migration or token hashing change. |
| Atomic refresh rotation and concurrency test | Not done | Existing refresh path unchanged. |
| Logout/logout-all/password change/reset/session revocation disconnect sockets | Not done | Membership eviction does not implement session revocation. |
| Enforce expiry on long-lived socket connections | Not done | Connection-time JWT checks remain; no expiry lifecycle added. |
| HttpOnly refresh cookie evaluation/implementation | Not done | Browser token storage unchanged. |
| Sessions screen and sign out a device | Not done | No endpoints/UI added. |
| Configurable email verification | Not done | No flow or configuration added. |

**Phase 5: product features**

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| Unread counts, mention badges and channel mute | Not done | No schema/API/UI changes for these behaviors. |
| Authorized PostgreSQL full-text search | Not done | No search implementation or tests. |
| Attachments, limits, local/S3-compatible storage, authorized downloads and previews | Not done | No storage abstraction or browser flow added. |
| Reports, moderation, kick/ban/timeout and spam controls | Partly done | Moderator message deletion added under 1.2; existing kick now evicts locally. Reports, ban/timeout and additional spam protections not implemented or verified. |
| Browser mention notifications | Not done | No permission prompt or notification flow added. |

**Phase 6: voice**

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| Microphone permission, devices, capture/playback | Not done | Frontend unchanged. |
| Peer connections, real mute/deafen, speaking indicators and cleanup | Not done | No browser media state machine added. |
| Join/leave/error/reconnect and microphone release | Not done | Backend access checks do not establish audio. |
| Configured STUN/TURN and credentials | Not done | No audio client or ICE configuration added. |
| Reliable 1:1 audio, then bounded mesh groups/SFU recommendation | Not done | No audio or cross-network test run. |
| Screen sharing after audio verification | Not done | Only signaling access was hardened; no working browser sharing flow added. |
| Real-network verification | Not done | Needs human verification after implementation and TURN setup. |

**Phase 7: operations**

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| Liveness/readiness and Docker readiness check | Not done | Existing health/controller and Docker healthcheck unchanged. |
| GitHub Actions clean-checkout pipeline, DB/migration/browser tests | Not done | No CI workflow added; local full checks are blocked. |
| Graceful HTTP/socket shutdown | Not done | No shutdown lifecycle changes beyond revocation listener cleanup. |
| Structured logs, metrics and configured error tracking | Not done | No complete instrumentation added. |
| PostgreSQL backup/restore scripts and tested restore | Not done | No restore performed or scripts added. |
| `docs/DEPLOYMENT.md`, env/HTTPS/proxy/TURN/scaling documentation | Not done | DECISIONS and this report do not substitute for the requested deployment guide. |
| Multi-instance Redis adapter and distributed connection/voice state | Not done | Registries and revocation buses remain single-process. Do not deploy multiple instances assuming shared state. |
| Explicit-workload load test and measured capacity | Not done | No load test or capacity measurement was performed. |

**Definition-of-done checklist**

| Acceptance criterion | Status |
| --- | --- |
| Two-browser normal UI sends appear instantly in both | Not done: HTTP publishing gap remains. |
| Nonmembers cannot receive private live data or use private voice/signaling | Partly done: handler checks pass; real integration tests blocked. |
| Reconnect recovers missed messages, retries do not duplicate | Not done. |
| DMs, replies, reactions, pins and profile saving work end to end | Not done. |
| Configured password reset and revocable sessions | Not done. |
| CI green on a clean checkout | Not done. |
| Empty-database migrations and schema match | Partly done: repair prepared, not applied/diffed. |
| Item-by-item report and human setup list | Done: this document and saved verification outputs. |

**Latest environment recheck**

After the next request to complete all units, `npm ping --fetch-retries=0 --fetch-timeout=10000` again failed with EAI_AGAIN for registry.npmjs.org. Docker again denied access to /var/run/docker.sock; no psql/postgres executable is available. Phase 1 cursor work continued locally, but the real integration gate remains blocked.

**2026-12-03 permission rejection**

A fresh normal npm connectivity check again failed with EAI_AGAIN; Docker access was denied and PostgreSQL is absent. The user authorized downloading dependencies. An out-of-sandbox `npm ping` request was then rejected by automatic approval review before execution: this session has `sandbox_approval: false`. No separate permission-request tool is exposed. The supplied password was not used or stored. Network/session permissions must be changed externally before dependency downloads can run here.

**Human setup required to resume verification**

1. Provide working npm registry connectivity to this execution environment. Then run `npm ci` successfully. Earlier failed `npm ci` removed the previous ignored `node_modules`; restoring command links and cached Zod did not restore the entire dependency tree.
2. Make a disposable local PostgreSQL database available. The existing integration harness targets `postgresql://bridge:password@localhost:5432/bridge_test`; these are test-fixture values, not credentials supplied in chat. The existing integration fixtures truncate tables. Never target a database containing useful data.
3. Generate the Prisma client using the server schema. On a newly created empty disposable database, apply the full migration history and compare the resulting schema with `apps/server/prisma/schema.prisma`. Record the actual diff and resolve any mismatch before considering migration verification complete.
4. Build shared packages, rerun build/type-check/lint/all existing tests, then the named socket/transaction suites. Resolve any newly exposed pre-existing application failures explicitly. This pass could not determine the full application baseline because dependencies never installed successfully.
5. After Phase 1 passes, continue Phase 2. Later phases still need implementation before SMTP, storage, TURN or production-hosting configuration can be exercised.

No push, deploy, real-email send, system permission change, database migration execution or destructive database operation occurred. All implementation commits are local.

### Dependency recovery — December 4, latest result

This supersedes the earlier statement that the dependency tree could not be restored.

- Preserved failed dependency directories under ignored `.cache/`; no source, lockfile or database data was deleted. The initial failed root tree is `.cache/node_modules.failed-20261204-login`.
- Verified 717 applicable archive integrity hashes against the lockfile. Another 23 lockfile entries lack archive URLs/integrity; recovered their registry metadata and matching archive hashes from the existing npm cache. Used a temporary writable cache under `/tmp/bridge-npm-recovery-cache`; no dependency versions or lockfile entries changed.
- `npm ci --offline --ignore-scripts --cache /tmp/bridge-npm-recovery-cache --logs-dir=/tmp/bridge-dependency-recovery-logs --no-audit --no-fund --fetch-retries=0`: exit 0, **added 752 packages in 28s**. Installation hooks remain incomplete.
- `npm rebuild` with cached Prisma engine overrides: exit 1, esbuild binary validation `spawnSync ... EPERM`. Original engine binary SHA256 checks passed before copying them into the restored dependency tree.
- Explicit Prisma generation loaded the schema but produced no usable generated client; `node scripts/verify-prisma-client.cjs` exits 1 and reports all 18 missing models. Do not infer generation success from the CLI exit alone.
- `node scripts/workspace-resolution.test.cjs`: 2 passed. `node scripts/prisma-client-check.test.cjs`: 4 passed (guard behavior; not proof of a usable generated client).
- `npm run test --workspace=@bridge/web -- --runInBand src/services/services.spec.ts src/features/auth/auth-forms.spec.tsx`: 2 suites, 17 tests passed.
- Shared package TypeScript build (`tsc -b packages/types packages/contracts packages/utils packages/constants packages/logger packages/config`): exit 0.
- `npm run dev --workspace=@bridge/web`: exit 1, `listen EPERM ... :3101`. This execution environment still cannot host the app. PostgreSQL connectivity and end-to-end login remain unverified.
- Preserved existing user edits in `apps/server/tsconfig.json` and `apps/web/next-env.d.ts`. The former specifies `ignoreDeprecations: "6.0"`, while restored TypeScript is 5.9.3. For the existing ts-node development command, temporarily override this using `TS_NODE_COMPILER_OPTIONS='{"ignoreDeprecations":"5.0"}'`; a permanent change to the user's configuration was not made here.

Next steps in a normal user terminal, with both dev servers stopped:

```bash
cd /run/media/ayushkumarsingh/Windows-SSD1/Projects/Discord_clone/Bridge
npm rebuild && TS_NODE_COMPILER_OPTIONS='{"ignoreDeprecations":"5.0"}' npm run dev --workspace=@bridge/server
```

The predev command generates and verifies Prisma Client before building shared packages. Wait for backend startup to succeed. PostgreSQL must be reachable with the existing local configuration; this recovery has not applied migrations or changed database data. In a second terminal, start `npm run dev --workspace=@bridge/web` from the same repository, without another install. Open `http://localhost:3101/register`.

No push occurred. The remaining hardening phases retain their earlier incomplete statuses.

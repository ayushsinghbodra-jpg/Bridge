# Hardening decisions

## Channel visibility and roles

The existing schema has server membership and fixed roles (OWNER, ADMIN, MODERATOR, MEMBER), but no channel permission overrides. All current server members may view its channels. Socket room access uses that same rule as HTTP message history. This pass does not invent a channel ACL system. Message edits require current membership and authorship; deletes require current membership and either authorship or a moderator/admin/owner role.

## Voice device ownership

A user may have multiple chat/DM connections, but only one device owns their voice participation. Joining voice on another device moves participation and removes the previous device from its voice room. Only the owning connection may change voice state or signal peers. Closing an unrelated tab must not disconnect the voice owner. Browser audio remains Phase 6 work.

## Revocation scope

The access invalidation bus and gateway connection/voice registries are single-process. Membership leave, kick, server deletion, ownership changes, and DM participant removal await local room eviction before acknowledging success. Joining and eviction serialize per user to prevent a delayed room join undoing eviction. Multi-instance deployment is not supported by this change; Phase 7 requires distributed state and revocation.

## Verification boundary

The offline regression harness executes production handlers with real shared Zod schemas and explicit framework/transport/persistence test doubles. It does not validate Nest dependency injection, actual Socket.IO delivery, Prisma SQL, or PostgreSQL transactions. The normal Jest and database/socket integration suites remain required. A successful offline check never marks an entire phase complete.

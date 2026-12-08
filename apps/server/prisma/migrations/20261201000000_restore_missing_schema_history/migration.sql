-- Restore objects already declared in schema.prisma but missing from tracked history.
-- Additive only. Explicit transaction prevents a partially applied repair.
-- Verify on an empty disposable database before applying to any existing database.
BEGIN;

ALTER TABLE "messages" ADD COLUMN "reply_to_id" TEXT;
CREATE INDEX "messages_reply_to_id_idx" ON "messages"("reply_to_id");
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_fkey"
  FOREIGN KEY ("reply_to_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "AuditAction" AS ENUM (
  'SERVER_CREATED', 'SERVER_UPDATED', 'OWNERSHIP_TRANSFERRED', 'ROLE_CHANGED',
  'MEMBER_JOINED', 'MEMBER_LEFT', 'MEMBER_KICKED', 'MEMBER_NICKNAME_CHANGED',
  'CHANNEL_CREATED', 'CHANNEL_UPDATED', 'CHANNEL_DELETED', 'INVITE_CREATED', 'INVITE_REVOKED'
);

CREATE TABLE "pinned_messages" (
  "id" TEXT NOT NULL,
  "message_id" TEXT NOT NULL,
  "channel_id" TEXT NOT NULL,
  "server_id" TEXT NOT NULL,
  "pinned_by" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "pinned_messages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pinned_messages_message_id_key" ON "pinned_messages"("message_id");
CREATE INDEX "pinned_messages_channel_id_created_at_idx" ON "pinned_messages"("channel_id", "created_at");
ALTER TABLE "pinned_messages" ADD CONSTRAINT "pinned_messages_message_id_fkey"
  FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pinned_messages" ADD CONSTRAINT "pinned_messages_channel_id_fkey"
  FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pinned_messages" ADD CONSTRAINT "pinned_messages_server_id_fkey"
  FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pinned_messages" ADD CONSTRAINT "pinned_messages_pinned_by_fkey"
  FOREIGN KEY ("pinned_by") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "custom_emojis" (
  "id" TEXT NOT NULL,
  "server_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "image_url" TEXT NOT NULL,
  "uploader_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "custom_emojis_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "custom_emojis_server_id_name_key" ON "custom_emojis"("server_id", "name");
CREATE INDEX "custom_emojis_server_id_idx" ON "custom_emojis"("server_id");
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_server_id_fkey"
  FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "custom_emojis" ADD CONSTRAINT "custom_emojis_uploader_id_fkey"
  FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "audit_logs" (
  "id" TEXT NOT NULL,
  "server_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "action" "AuditAction" NOT NULL,
  "target_id" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_logs_server_id_created_at_idx" ON "audit_logs"("server_id", "created_at");
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_server_id_fkey"
  FOREIGN KEY ("server_id") REFERENCES "servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;

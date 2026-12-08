import { z } from "zod";
import { sendMessageSchema, editMessageSchema } from "./message";
import { sendDmSchema, editDmSchema } from "./dm";

export const resourceIdSchema = z.string().cuid("Invalid resource ID");
export const paginationSchema = z.object({
  cursor: resourceIdSchema.optional(),
  take: z.coerce.number().int().min(1).max(100).default(50),
});
const channel = z.object({ channelId: resourceIdSchema });
const conversation = z.object({ conversationId: resourceIdSchema });
const signal = channel.extend({ targetUserId: resourceIdSchema });
const description = (type: "offer" | "answer") => z.object({
  type: z.literal(type), sdp: z.string().min(1).max(100_000),
});
export const socketPayloadSchemas = {
  "channel:join": channel,
  "channel:leave": channel,
  "message:send": channel.extend(sendMessageSchema.shape),
  "message:edit": channel.extend({ messageId: resourceIdSchema, ...editMessageSchema.shape }),
  "message:delete": channel.extend({ messageId: resourceIdSchema }),
  "typing:start": channel,
  "typing:stop": channel,
  "voice:join": channel,
  "voice:leave": channel,
  "voice:get": channel,
  "voice:update": channel.extend({ muted: z.boolean().optional(), deafened: z.boolean().optional(), screenSharing: z.boolean().optional() }),
  "rtc:offer": signal.extend({ offer: description("offer") }),
  "rtc:answer": signal.extend({ answer: description("answer") }),
  "rtc:ice-candidate": signal.extend({ candidate: z.object({
    candidate: z.string().max(4096).optional(),
    sdpMid: z.string().max(256).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(65535).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  }) }),
  "rtc:screen-share-started": channel,
  "rtc:screen-share-stopped": channel,
  "conversation:join": conversation,
  "conversation:leave": conversation,
  "dm:send": conversation.extend(sendDmSchema.shape),
  "dm:edit": conversation.extend({ messageId: resourceIdSchema, ...editDmSchema.shape }),
  "dm:delete": conversation.extend({ messageId: resourceIdSchema }),
  "dm:typing:start": conversation,
  "dm:typing:stop": conversation,
  "dm:read": conversation,
} as const;

import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Server, Socket } from "socket.io";
import { DmService } from "./dm.service";
import { PrismaService } from "../../prisma/prisma.service";
import { conversationRevocations } from "../../common/access-revocations";
import { sendDmSchema, editDmSchema, socketPayloadSchemas } from "@bridge/types";

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL ?? "http://localhost:3101",
    credentials: true,
  },
  namespace: "/dm",
})
export class DmGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(DmGateway.name);
  private socketToUser = new Map<string, string>();
  private userToSocket = new Map<string, Set<string>>();
  private clients = new Map<string, Socket>();
  private pendingAccess = new Map<string, Promise<void>>();
  private unsubscribeRevocations = conversationRevocations.subscribe((conversationId, userId) =>
    this.revokeConversationAccess(conversationId, userId));

  onModuleDestroy() {
    this.unsubscribeRevocations();
  }

  private withAccessLock<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.pendingAccess.get(userId) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(operation);
    const settled = result.then(() => undefined, () => undefined);
    this.pendingAccess.set(userId, settled);
    void settled.then(() => {
      if (this.pendingAccess.get(userId) === settled) this.pendingAccess.delete(userId);
    });
    return result;
  }

  private async revokeConversationAccess(conversationId: string, userId?: string) {
    const users = userId ? [userId] : [...this.userToSocket.keys()];
    await Promise.all(users.map((id) => this.withAccessLock(id, async () => {
      for (const socketId of this.userToSocket.get(id) ?? []) {
        const client = this.clients.get(socketId);
        if (!client) continue;
        await client.leave(`conversation:${conversationId}`);
        client.emit("conversation:removed", { conversationId });
      }
    })));
  }

  private valid(client: Socket, event: keyof typeof socketPayloadSchemas, value: unknown): boolean {
    if (socketPayloadSchemas[event].safeParse(value).success) return true;
    client.emit("error", { message: "Invalid socket payload", event });
    return false;
  }

  private async canAccess(client: Socket, conversationId: string): Promise<boolean> {
    const userId = this.getUserId(client);
    if (!userId) return false;
    const participant = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
    if (participant) return true;
    await client.leave(`conversation:${conversationId}`);
    client.emit("error", { message: "Conversation access denied" });
    return false;
  }

  constructor(
    private readonly jwtService: JwtService,
    private readonly dmService: DmService,
    private readonly prisma: PrismaService,
  ) {}

  /** Authenticate in middleware so no event can arrive before registration. */
  afterInit(server: Server) {
    server.use((client, next) => {
      this.authenticate(client).then(
        () => next(),
        () => next(new Error("Unauthorized")),
      );
    });
  }

  private async authenticate(client: Socket) {
    const token =
      (client.handshake.auth as Record<string, string> | undefined)?.token ||
      client.handshake.headers?.authorization?.replace("Bearer ", "");
    if (!token) throw new Error("Missing token");

    const payload = this.jwtService.verify(token);
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true },
    });
    if (!user) throw new Error("Unknown user");

    this.socketToUser.set(client.id, user.id);
    const connections = this.userToSocket.get(user.id) ?? new Set<string>();
    connections.add(client.id);
    this.userToSocket.set(user.id, connections);
    this.clients.set(client.id, client);
    this.logger.log(`DM socket connected: ${user.id}`);
  }

  handleDisconnect(client: Socket) {
    const userId = this.socketToUser.get(client.id);
    if (userId) {
      const connections = this.userToSocket.get(userId);
      connections?.delete(client.id);
      if (!connections?.size) this.userToSocket.delete(userId);
      this.socketToUser.delete(client.id);
      this.clients.delete(client.id);
    }
  }

  private getUserId(client: Socket): string | null {
    return this.socketToUser.get(client.id) ?? null;
  }

  @SubscribeMessage("conversation:join")
  async handleConversationJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!this.valid(client, "conversation:join", data)) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    await this.withAccessLock(userId, async () => {
      if (await this.canAccess(client, data.conversationId)) {
        await client.join(`conversation:${data.conversationId}`);
      }
    });
  }

  @SubscribeMessage("conversation:leave")
  async handleConversationLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!this.valid(client, "conversation:leave", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    await client.leave(`conversation:${data.conversationId}`);
  }

  @SubscribeMessage("dm:send")
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; content: string; replyToId?: string },
  ) {
    if (!this.valid(client, "dm:send", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    const parsed = sendDmSchema.safeParse(data);
    if (!parsed.success) {
      client.emit("error", { message: "Validation failed", errors: parsed.error.issues });
      return;
    }

    try {
      const message = await this.dmService.sendMessage(
        data.conversationId,
        userId,
        parsed.data.content,
        parsed.data.replyToId,
      );
      this.server.to(`conversation:${data.conversationId}`).emit("dm:new", message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("dm:edit")
  async handleEdit(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; messageId: string; content: string },
  ) {
    if (!this.valid(client, "dm:edit", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    const parsed = editDmSchema.safeParse(data);
    if (!parsed.success) {
      client.emit("error", { message: "Validation failed", errors: parsed.error.issues });
      return;
    }

    try {
      const message = await this.dmService.editMessage(
        data.conversationId,
        data.messageId,
        userId,
        parsed.data.content,
      );
      this.server.to(`conversation:${data.conversationId}`).emit("dm:update", message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to edit message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("dm:delete")
  async handleDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string; messageId: string },
  ) {
    if (!this.valid(client, "dm:delete", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    try {
      await this.dmService.deleteMessage(data.conversationId, data.messageId, userId);
      this.server.to(`conversation:${data.conversationId}`).emit("dm:delete", {
        conversationId: data.conversationId,
        messageId: data.messageId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("dm:typing:start")
  async handleTypingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!this.valid(client, "dm:typing:start", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    client.to(`conversation:${data.conversationId}`).emit("dm:typing:start", {
      conversationId: data.conversationId,
      userId,
    });
  }

  @SubscribeMessage("dm:typing:stop")
  async handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!this.valid(client, "dm:typing:stop", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    client.to(`conversation:${data.conversationId}`).emit("dm:typing:stop", {
      conversationId: data.conversationId,
      userId,
    });
  }

  @SubscribeMessage("dm:read")
  async handleRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: string },
  ) {
    if (!this.valid(client, "dm:read", data)) return;
    if (!(await this.canAccess(client, data.conversationId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    try {
      const read = await this.dmService.markRead(data.conversationId, userId);
      this.server.to(`conversation:${data.conversationId}`).emit("dm:read", read);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to mark as read";
      client.emit("error", { message: msg });
    }
  }
}

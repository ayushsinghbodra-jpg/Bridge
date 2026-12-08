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
import { MessageService } from "./message.service";
import { PrismaService } from "../../prisma/prisma.service";
import { socketPayloadSchemas } from "@bridge/types";
import { accessRevocations } from "../../common/access-revocations";

interface VoiceUser {
  userId: string;
  username: string;
  displayName: string | null;
  muted: boolean;
  deafened: boolean;
  screenSharing: boolean;
  socketId: string;
}

@WebSocketGateway({
  cors: {
    origin: process.env.FRONTEND_URL ?? "http://localhost:3101",
    credentials: true,
  },
  namespace: "/chat",
})
export class ChatGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(ChatGateway.name);
  private userMap = new Map<string, { userId: string; username: string; displayName: string | null }>();
  private voiceChannels = new Map<string, Map<string, VoiceUser>>();
  private userToSocket = new Map<string, Set<string>>();
  private clients = new Map<string, Socket>();
  private channelServers = new Map<string, string>();
  private pendingAccess = new Map<string, Promise<void>>();
  private unsubscribeRevocations = accessRevocations.subscribe((serverId, userId) =>
    this.revokeServerAccess(serverId, userId));

  onModuleDestroy() {
    this.unsubscribeRevocations();
  }

  // Serialize joins and revocations for each user so a late join cannot undo eviction.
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

  private valid(client: Socket, event: keyof typeof socketPayloadSchemas, value: unknown): boolean {
    if (socketPayloadSchemas[event].safeParse(value).success) return true;
    client.emit("error", { message: "Invalid socket payload", event });
    return false;
  }

  private async channelAccess(client: Socket, channelId: string, voice = false) {
    const userId = this.getUserId(client);
    if (!userId) return null;
    const channel = await this.prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel || (voice && channel.type !== "VOICE")) {
      client.emit("error", { message: "Channel access denied" });
      return null;
    }
    this.channelServers.set(channel.id, channel.serverId);
    const member = await this.prisma.member.findUnique({
      where: { userId_serverId: { userId, serverId: channel.serverId } },
    });
    if (!member) {
      await client.leave(`channel:${channelId}`);
      await client.leave(`voice:${channelId}`);
      client.emit("error", { message: "Channel access denied" });
      return null;
    }
    return channel;
  }

  private async signalTarget(client: Socket, channelId: string, targetUserId: string) {
    if (!(await this.channelAccess(client, channelId, true))) return null;
    const userId = this.getUserId(client)!;
    const participants = this.voiceChannels.get(channelId);
    if (participants?.get(userId)?.socketId !== client.id || !participants.has(targetUserId) || targetUserId === userId) return null;
    const target = this.clients.get(participants.get(targetUserId)!.socketId);
    if (!target || !(await this.channelAccess(target, channelId, true))) return null;
    return target.id;
  }

  private async revokeServerAccess(serverId: string, userId?: string) {
    const users = userId ? [userId] : [...this.userToSocket.keys()];
    await Promise.all(users.map((id) => this.withAccessLock(id, async () => {
      const channels = [...this.channelServers].filter(([, server]) => server === serverId).map(([id]) => ({ id }));
      for (const socketId of this.userToSocket.get(id) ?? []) {
        const client = this.clients.get(socketId);
        if (!client) continue;
        this.removeFromAllVoiceChannels(client, id, serverId);
        for (const channel of channels) {
          await client.leave(`channel:${channel.id}`);
          await client.leave(`voice:${channel.id}`);
        }
        client.emit("access:revoked", { serverId });
      }
    })));
  }

  constructor(
    private readonly jwtService: JwtService,
    private readonly messageService: MessageService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Authenticate in Socket.IO middleware so a socket only reaches "connect"
   * once it is registered. Authenticating in handleConnection let clients emit
   * events before registration finished, and those events were silently dropped.
   */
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
      (client.handshake.auth as Record<string, string>)?.token ||
      client.handshake.headers?.authorization?.replace("Bearer ", "");
    if (!token) throw new Error("Missing token");

    const payload = this.jwtService.verify(token);
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, username: true, displayName: true },
    });
    if (!user) throw new Error("Unknown user");

    this.userMap.set(client.id, {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
    });
    const connections = this.userToSocket.get(user.id) ?? new Set<string>();
    connections.add(client.id);
    this.userToSocket.set(user.id, connections);
    this.clients.set(client.id, client);
    this.logger.log(`Connected: ${user.username}`);
  }

  handleDisconnect(client: Socket) {
    const info = this.userMap.get(client.id);
    if (info) {
      this.logger.log(`Disconnected: ${info.username}`);
      this.removeFromAllVoiceChannels(client, info.userId);
      const connections = this.userToSocket.get(info.userId);
      connections?.delete(client.id);
      if (!connections?.size) this.userToSocket.delete(info.userId);
      this.clients.delete(client.id);
      this.userMap.delete(client.id);
    }
  }

  private getUserId(client: Socket): string | null {
    return this.userMap.get(client.id)?.userId ?? null;
  }

  private getUsername(client: Socket): string | null {
    return this.userMap.get(client.id)?.username ?? null;
  }

  private getVoiceUsers(channelId: string): VoiceUser[] {
    const channel = this.voiceChannels.get(channelId);
    return channel ? Array.from(channel.values()) : [];
  }

  private removeFromAllVoiceChannels(client: Socket, userId: string, serverId?: string) {
    for (const [channelId, users] of this.voiceChannels.entries()) {
      if (serverId && this.channelServers.get(channelId) !== serverId) continue;
      if (users.get(userId)?.socketId === client.id) {
        users.delete(userId);
        if (users.size === 0) {
          this.voiceChannels.delete(channelId);
        }
        this.server.to(`voice:${channelId}`).emit("voice:state", {
          channelId,
          users: this.getVoiceUsers(channelId),
        });
        this.server.to(`voice:${channelId}`).emit("rtc:peer-left", { userId });
        client.leave(`voice:${channelId}`);
      }
    }
  }

  // ── Text channels ──────────────────────────────────

  @SubscribeMessage("channel:join")
  async handleJoinChannel(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "channel:join", data)) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    await this.withAccessLock(userId, async () => {
      if (await this.channelAccess(client, data.channelId)) {
        await client.join(`channel:${data.channelId}`);
        client.emit("channel:joined", { channelId: data.channelId });
      }
    });
  }

  @SubscribeMessage("channel:leave")
  async handleLeaveChannel(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "channel:leave", data)) return;
    if (!(await this.channelAccess(client, data.channelId))) return;
    await client.leave(`channel:${data.channelId}`);
  }

  @SubscribeMessage("message:send")
  async handleSendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string; content: string; replyToId?: string },
  ) {
    if (!this.valid(client, "message:send", data)) return;
    if (!(await this.channelAccess(client, data.channelId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    try {
      const message = await this.messageService.send(data.channelId, userId, data.content, data.replyToId);
      this.server.to(`channel:${data.channelId}`).emit("message:new", message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("message:edit")
  async handleEditMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { messageId: string; content: string; channelId: string },
  ) {
    if (!this.valid(client, "message:edit", data)) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    try {
      const stored = await this.prisma.message.findUnique({ where: { id: data.messageId }, select: { channelId: true } });
      if (!stored || !(await this.channelAccess(client, stored.channelId))) return;
      const message = await this.messageService.edit(data.messageId, userId, data.content);
      this.server.to(`channel:${stored.channelId}`).emit("message:update", message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to edit message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("message:delete")
  async handleDeleteMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { messageId: string; channelId: string },
  ) {
    if (!this.valid(client, "message:delete", data)) return;
    const userId = this.getUserId(client);
    if (!userId) return;

    try {
      const stored = await this.prisma.message.findUnique({ where: { id: data.messageId }, select: { channelId: true } });
      if (!stored || !(await this.channelAccess(client, stored.channelId))) return;
      await this.messageService.delete(data.messageId, userId);
      this.server.to(`channel:${stored.channelId}`).emit("message:delete", { messageId: data.messageId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete message";
      client.emit("error", { message: msg });
    }
  }

  @SubscribeMessage("typing:start")
  async handleTypingStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "typing:start", data)) return;
    if (!(await this.channelAccess(client, data.channelId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    client.to(`channel:${data.channelId}`).emit("typing:start", {
      userId,
      username: this.getUsername(client),
    });
  }

  @SubscribeMessage("typing:stop")
  async handleTypingStop(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "typing:stop", data)) return;
    if (!(await this.channelAccess(client, data.channelId))) return;
    const userId = this.getUserId(client);
    if (!userId) return;
    client.to(`channel:${data.channelId}`).emit("typing:stop", { userId });
  }

  // ── Voice channels ─────────────────────────────────

  @SubscribeMessage("voice:join")
  async handleVoiceJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    const userId = this.getUserId(client);
    if (!userId) return;
    return this.withAccessLock(userId, async () => {
      if (!this.valid(client, "voice:join", data)) return;
      if (!(await this.channelAccess(client, data.channelId, true))) return;
      const info = this.userMap.get(client.id);
      if (!info) return;

      for (const socketId of this.userToSocket.get(info.userId) ?? []) {
        const previous = this.clients.get(socketId);
        if (previous) this.removeFromAllVoiceChannels(previous, info.userId);
      }

      if (!this.voiceChannels.has(data.channelId)) {
        this.voiceChannels.set(data.channelId, new Map());
      }

      const existingUsers = this.getVoiceUsers(data.channelId);

      const voiceUser: VoiceUser = {
        userId: info.userId,
        username: info.username,
        displayName: info.displayName,
        muted: false,
        deafened: false,
        screenSharing: false,
        socketId: client.id,
      };

      this.voiceChannels.get(data.channelId)!.set(info.userId, voiceUser);
      await client.join(`voice:${data.channelId}`);

      client.emit("rtc:existing-peers", {
        channelId: data.channelId,
        users: existingUsers.map((u) => ({
          userId: u.userId,
          username: u.username,
          displayName: u.displayName,
        })),
    });

    client.to(`voice:${data.channelId}`).emit("rtc:peer-joined", {
      userId: info.userId,
      username: info.username,
      displayName: info.displayName,
    });

    this.server.to(`voice:${data.channelId}`).emit("voice:state", {
      channelId: data.channelId,
      users: this.getVoiceUsers(data.channelId),
    });

    this.logger.log(`${info.username} joined voice ${data.channelId}`);
    });
  }

  @SubscribeMessage("voice:leave")
  async handleVoiceLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "voice:leave", data)) return;
    if (!(await this.channelAccess(client, data.channelId, true))) return;
    if (this.voiceChannels.get(data.channelId)?.get(this.getUserId(client)!)?.socketId !== client.id) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    const channel = this.voiceChannels.get(data.channelId);
    if (channel) {
      channel.delete(info.userId);
      if (channel.size === 0) {
        this.voiceChannels.delete(data.channelId);
      }
    }

    await client.leave(`voice:${data.channelId}`);

    this.server.to(`voice:${data.channelId}`).emit("voice:state", {
      channelId: data.channelId,
      users: this.getVoiceUsers(data.channelId),
    });

    this.server.to(`voice:${data.channelId}`).emit("rtc:peer-left", {
      userId: info.userId,
    });

    client.emit("voice:state", {
      channelId: data.channelId,
      users: this.getVoiceUsers(data.channelId),
    });

    this.logger.log(`${info.username} left voice ${data.channelId}`);
  }

  @SubscribeMessage("voice:update")
  async handleVoiceUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string; muted?: boolean; deafened?: boolean; screenSharing?: boolean },
  ) {
    if (!this.valid(client, "voice:update", data)) return;
    if (!(await this.channelAccess(client, data.channelId, true))) return;
    if (this.voiceChannels.get(data.channelId)?.get(this.getUserId(client)!)?.socketId !== client.id) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    const channel = this.voiceChannels.get(data.channelId);
    if (!channel) return;

    const voiceUser = channel.get(info.userId);
    if (!voiceUser) return;

    if (data.muted !== undefined) voiceUser.muted = data.muted;
    if (data.deafened !== undefined) voiceUser.deafened = data.deafened;
    if (data.screenSharing !== undefined) voiceUser.screenSharing = data.screenSharing;

    this.server.to(`voice:${data.channelId}`).emit("voice:state", {
      channelId: data.channelId,
      users: this.getVoiceUsers(data.channelId),
    });
  }

  @SubscribeMessage("voice:get")
  async handleVoiceGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "voice:get", data)) return;
    if (!(await this.channelAccess(client, data.channelId, true))) return;
    client.emit("voice:state", {
      channelId: data.channelId,
      users: this.getVoiceUsers(data.channelId),
    });
  }

  // ── WebRTC Signaling ───────────────────────────────

  @SubscribeMessage("rtc:offer")
  async handleRtcOffer(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { targetUserId: string; offer: RTCSessionDescriptionInit; channelId: string },
  ) {
    if (!this.valid(client, "rtc:offer", data)) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    const targetSocketId = await this.signalTarget(client, data.channelId, data.targetUserId);
    if (!targetSocketId) return;

    this.server.to(targetSocketId).emit("rtc:offer", {
      fromUserId: info.userId,
      offer: data.offer,
      channelId: data.channelId,
    });
  }

  @SubscribeMessage("rtc:answer")
  async handleRtcAnswer(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { targetUserId: string; answer: RTCSessionDescriptionInit; channelId: string },
  ) {
    if (!this.valid(client, "rtc:answer", data)) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    const targetSocketId = await this.signalTarget(client, data.channelId, data.targetUserId);
    if (!targetSocketId) return;

    this.server.to(targetSocketId).emit("rtc:answer", {
      fromUserId: info.userId,
      answer: data.answer,
      channelId: data.channelId,
    });
  }

  @SubscribeMessage("rtc:ice-candidate")
  async handleRtcIceCandidate(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { targetUserId: string; candidate: RTCIceCandidateInit; channelId: string },
  ) {
    if (!this.valid(client, "rtc:ice-candidate", data)) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    const targetSocketId = await this.signalTarget(client, data.channelId, data.targetUserId);
    if (!targetSocketId) return;

    this.server.to(targetSocketId).emit("rtc:ice-candidate", {
      fromUserId: info.userId,
      candidate: data.candidate,
      channelId: data.channelId,
    });
  }

  @SubscribeMessage("rtc:screen-share-started")
  async handleScreenShareStarted(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "rtc:screen-share-started", data)) return;
    if (!(await this.channelAccess(client, data.channelId, true))) return;
    if (this.voiceChannels.get(data.channelId)?.get(this.getUserId(client)!)?.socketId !== client.id) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    client.to(`voice:${data.channelId}`).emit("rtc:screen-share-started", {
      userId: info.userId,
    });
  }

  @SubscribeMessage("rtc:screen-share-stopped")
  async handleScreenShareStopped(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { channelId: string },
  ) {
    if (!this.valid(client, "rtc:screen-share-stopped", data)) return;
    if (!(await this.channelAccess(client, data.channelId, true))) return;
    if (this.voiceChannels.get(data.channelId)?.get(this.getUserId(client)!)?.socketId !== client.id) return;
    const info = this.userMap.get(client.id);
    if (!info) return;

    client.to(`voice:${data.channelId}`).emit("rtc:screen-share-stopped", {
      userId: info.userId,
    });
  }
  
  broadcastToChannel(channelId : string , event : string , payload : unknown){
    this.server.to(`channel:${channelId}`).emit(event,payload);
  }

  private getUserid(client : Socket) : string | null {
    return this.userMap.get(client.id)?.userId ??null
  }

}

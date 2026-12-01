import { joinWithInvite } from "../utils/invite-helpers";
import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import { INestApplication } from '@nestjs/common';
import type { Socket } from 'socket.io-client';
import { createTestApp } from '../utils/test-app';
import { clearTestDb } from '../utils/test-db';
import { registerAndLoginUser, TestUser } from '../utils/auth-helpers';
import { createSocketClient, waitForEvent } from '../utils/socket-helpers';
import { ServerService } from '../../src/server/server.service';
import { MemberService } from '../../src/server/member.service';
import { ChannelService } from '../../src/channel/channel/channel.service';

describe('Chat Gateway E2E', () => {
  let app: INestApplication;
  let serverService: ServerService;
  let channelService: ChannelService;
  let userAlice: TestUser;
  let userBob: TestUser;
  let serverId: string;
  let channelId: string;
  let baseUrl: string;
  const activeSockets: Socket[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    await app.listen(0);
    const address = app.getHttpServer().address();
    const port = typeof address === 'string' ? 3000 : address.port;
    baseUrl = `http://localhost:${port}`;

    serverService = app.get(ServerService);
    channelService = app.get(ChannelService);
  });

  afterAll(async () => {
    for (const socket of activeSockets) {
      if (socket.connected) socket.disconnect();
    }
    await app.close();
  });

  beforeEach(async () => {
    for (const socket of activeSockets.splice(0)) socket.disconnect();
    await clearTestDb();
    userAlice = await registerAndLoginUser(app);
    userBob = await registerAndLoginUser(app);

    const server = await serverService.create(
      { name: 'Gateway Server', visibility: 'private' },
      userAlice.id
    );
    serverId = server.id;

    // Add Bob to server
    const memberService = app.get(MemberService);
    await joinWithInvite(app, serverId, userAlice.id, userBob.id);

    const channel = await channelService.create(
      serverId,
      { name: 'ws-chat', type: 'text' },
      userAlice.id
    );
    channelId = channel.id;
  });

  it('should connect authenticated user to chat gateway', async () => {
    const socket = createSocketClient(baseUrl, '/chat', userAlice.token);
    activeSockets.push(socket);

    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', (err) => reject(err));
    });

    expect(socket.connected).toBe(true);
  });

  it('should broadcast message to channel members', async () => {
    const socketAlice = createSocketClient(baseUrl, '/chat', userAlice.token);
    const socketBob = createSocketClient(baseUrl, '/chat', userBob.token);
    activeSockets.push(socketAlice, socketBob);

    await Promise.all([
      new Promise<void>((r) => socketAlice.on('connect', () => r())),
      new Promise<void>((r) => socketBob.on('connect', () => r())),
    ]);

    // Both join the channel
    socketAlice.emit('channel:join', { channelId });
    socketBob.emit('channel:join', { channelId });

    // Wait slightly for join room to process
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Bob listens for message:new
    const messagePromise = waitForEvent<{ content: string }>(socketBob, 'message:new');

    // Alice sends a message
    socketAlice.emit('message:send', {
      channelId,
      content: 'Realtime WebSocket message!',
    });

    const receivedMessage = await messagePromise;
    expect(receivedMessage.content).toBe('Realtime WebSocket message!');
  });

  it('should broadcast typing indicator', async () => {
    const socketAlice = createSocketClient(baseUrl, '/chat', userAlice.token);
    const socketBob = createSocketClient(baseUrl, '/chat', userBob.token);
    activeSockets.push(socketAlice, socketBob);

    await Promise.all([
      new Promise<void>((r) => socketAlice.on('connect', () => r())),
      new Promise<void>((r) => socketBob.on('connect', () => r())),
    ]);

    socketAlice.emit('channel:join', { channelId });
    socketBob.emit('channel:join', { channelId });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const typingPromise = waitForEvent<{ userId: string }>(socketBob, 'typing:start');

    socketAlice.emit('typing:start', { channelId });

    const typingData = await typingPromise;
    expect(typingData.userId).toBe(userAlice.id);
  });
  async function connected(user: TestUser) {
    const socket = createSocketClient(baseUrl, '/chat', user.token);
    activeSockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    return socket;
  }

  async function joined(socket: Socket) {
    const ready = waitForEvent(socket, 'channel:joined');
    socket.emit('channel:join', { channelId });
    await ready;
  }

  it('rejects outsider subscriptions, typing, voice and signaling', async () => {
    const outsider = await registerAndLoginUser(app);
    const socket = await connected(outsider);
    for (const [event, payload] of [
      ['channel:join', { channelId }],
      ['typing:start', { channelId }],
      ['voice:join', { channelId }],
      ['rtc:offer', { channelId, targetUserId: userAlice.id, offer: { type: 'offer', sdp: 'test' } }],
    ] as const) {
      const denied = waitForEvent<{ message: string }>(socket, 'error');
      socket.emit(event, payload);
      expect((await denied).message).toBe('Channel access denied');
    }
  });

  it('evicts both member tabs on kick and stops live delivery', async () => {
    const owner = await connected(userAlice);
    const firstTab = await connected(userBob);
    const secondTab = await connected(userBob);
    await Promise.all([joined(owner), joined(firstTab), joined(secondTab)]);
    const firstRevoked = waitForEvent(firstTab, 'access:revoked');
    const secondRevoked = waitForEvent(secondTab, 'access:revoked');
    await app.get(MemberService).kick(serverId, userBob.id, userAlice.id);
    await Promise.all([firstRevoked, secondRevoked]);
    const received: unknown[] = [];
    firstTab.on('message:new', message => received.push(message));
    secondTab.on('message:new', message => received.push(message));
    const ownerEcho = waitForEvent(owner, 'message:new');
    owner.emit('message:send', { channelId, content: 'Members only after removal' });
    await ownerEcho;
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(received).toEqual([]);
  });

});

import { INestApplication } from '@nestjs/common';
import { createTestApp } from '../utils/test-app';
import { clearTestDb, testDb } from '../utils/test-db';
import { joinWithInvite } from '../utils/invite-helpers';
import { ServerService } from '../../src/server/server.service';
import { InviteService } from '../../src/server/invite.service';
import { MessageService } from '../../src/message/message/message.service';
import { MentionServices } from '../../src/mentions/mention.service';
import { DmService } from '../../src/dm/dm/dm.service';
import { PinningService } from '../../src/pinning/pinning.service';

/** Required real-PostgreSQL verification; the offline harness cannot replace these tests. */
describe('Phase 1 transactional consistency', () => {
  let app: INestApplication;
  let ownerId: string;
  let firstId: string;
  let secondId: string;
  let serverId: string;
  let channelId: string;

  beforeAll(async () => { app = await createTestApp(); });
  afterAll(async () => { await app?.close(); });
  beforeEach(async () => {
    await clearTestDb();
    const users = await Promise.all(['owner', 'alice', 'bobby'].map(username => testDb.user.create({
      data: { username, email: `${username}@example.test`, password: 'unused-service-test-password' },
    })));
    [ownerId, firstId, secondId] = users.map(user => user.id);
    const server = await app.get(ServerService).create({ name: 'Consistency', visibility: 'private' }, ownerId);
    serverId = server.id;
    channelId = (await testDb.channel.findFirstOrThrow({ where: { serverId } })).id;
  });

  it('supports reply, pin, emoji and audit objects restored to migration history', async () => {
    const messages = app.get(MessageService);
    const original = await messages.send(channelId, ownerId, 'Original');
    const reply = await messages.send(channelId, ownerId, 'Reply', original.id);
    expect(reply.replyTo?.id).toBe(original.id);
    await expect(testDb.pinnedMessage.create({ data: {
      messageId: original.id, channelId, serverId, pinnedBy: ownerId,
    } })).resolves.toHaveProperty('messageId', original.id);
    await expect(testDb.customEmoji.create({ data: {
      serverId, name: 'test_emoji', imageUrl: 'https://example.test/emoji.png', uploaderId: ownerId,
    } })).resolves.toHaveProperty('name', 'test_emoji');
    await expect(testDb.auditLog.create({ data: {
      serverId, actorId: ownerId, action: 'SERVER_UPDATED', metadata: { source: 'migration-test' },
    } })).resolves.toHaveProperty('action', 'SERVER_UPDATED');
  });

  it('rejects missing and foreign channel-history cursors', async () => {
    const otherServer = await app.get(ServerService).create({ name: 'Other scope', visibility: 'private' }, ownerId);
    const otherChannel = await testDb.channel.findFirstOrThrow({ where: { serverId: otherServer.id } });
    const foreignMessage = await app.get(MessageService).send(otherChannel.id, ownerId, 'Other channel');
    await expect(app.get(MessageService).list(channelId, ownerId, foreignMessage.id)).rejects.toThrow('Invalid cursor');
    await expect(app.get(MessageService).list(channelId, ownerId, 'cl000000000000000000009999')).rejects.toThrow('Invalid cursor');
  });

  it('rejects a DM-history cursor belonging to another conversation', async () => {
    const service = app.get(DmService);
    const first = await service.createConversation(ownerId, 'DM', [firstId]);
    const second = await service.createConversation(ownerId, 'DM', [secondId]);
    const foreignMessage = await service.sendMessage(second.id, ownerId, 'Other conversation');
    await expect(service.listMessages(first.id, ownerId, foreignMessage.id)).rejects.toThrow('Invalid cursor');
  });

  it('rejects private servers as public-discovery pagination anchors', async () => {
    await expect(app.get(ServerService).listPublic(serverId)).rejects.toThrow('Invalid cursor');
  });

  it('pins and unpins with the declared Prisma user relation and the public user response', async () => {
    const message = await app.get(MessageService).send(channelId, ownerId, 'Pin roundtrip');
    const pins = app.get(PinningService);
    const pinned = await pins.pin(channelId, message.id, ownerId);
    expect(pinned.pinnedBy.id).toBe(ownerId);
    expect((await pins.listPinned(channelId, ownerId)).messages[0].pinnedBy.id).toBe(ownerId);
    expect((await pins.unpin(channelId, message.id, ownerId)).pinnedBy.id).toBe(ownerId);
    expect(await testDb.pinnedMessage.count({ where: { messageId: message.id } })).toBe(0);
  });

  it('cannot use moderator rights in one channel to unpin from another server', async () => {
    const otherServer = await app.get(ServerService).create({ name: 'Private pin scope', visibility: 'private' }, firstId);
    const otherChannel = await testDb.channel.findFirstOrThrow({ where: { serverId: otherServer.id } });
    const message = await app.get(MessageService).send(otherChannel.id, firstId, 'Other server pin');
    const pins = app.get(PinningService);
    const pin = await pins.pin(otherChannel.id, message.id, firstId);
    await expect(pins.unpin(channelId, message.id, ownerId)).rejects.toThrow('not pinned in this channel');
    expect(await testDb.pinnedMessage.findUnique({ where: { id: pin.id } })).not.toBeNull();
  });

  it('allows exactly one concurrent claimant of a single-use invitation', async () => {
    const invites = app.get(InviteService);
    const invite = await invites.create(serverId, { maxUses: 1 }, ownerId);
    const claims = await Promise.allSettled([
      invites.useInvite(invite.code, firstId), invites.useInvite(invite.code, secondId),
    ]);
    expect(claims.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(await testDb.member.count({ where: { serverId, userId: { in: [firstId, secondId] } } })).toBe(1);
    expect((await testDb.invite.findUniqueOrThrow({ where: { id: invite.id } })).uses).toBe(1);
  });

  it('rolls back a claimed use if membership creation fails', async () => {
    const invites = app.get(InviteService);
    const invite = await invites.create(serverId, { maxUses: 1 }, ownerId);
    // An unknown user fails the real user foreign key after the conditional claim.
    await expect(invites.useInvite(invite.code, 'cl000000000000000000009999')).rejects.toThrow();
    expect((await testDb.invite.findUniqueOrThrow({ where: { id: invite.id } })).uses).toBe(0);
    await expect(invites.useInvite(invite.code, firstId)).resolves.toHaveProperty('userId', firstId);
  });

  it('does not persist a message when required mention processing fails', async () => {
    const mentions = app.get(MentionServices);
    const failure = jest.spyOn(mentions, 'processMentions').mockRejectedValueOnce(new Error('forced mention failure'));
    try {
      await expect(app.get(MessageService).send(channelId, ownerId, '@alice')).rejects.toThrow('forced mention failure');
      expect(await testDb.message.count({ where: { channelId } })).toBe(0);
    } finally { failure.mockRestore(); }
  });

  it('reconciles edited mentions and rolls back both edits and mentions on failure', async () => {
    await joinWithInvite(app, serverId, ownerId, firstId);
    await joinWithInvite(app, serverId, ownerId, secondId);
    const messages = app.get(MessageService);
    const message = await messages.send(channelId, ownerId, '@alice hello');
    expect(await testDb.mention.findMany({ where: { messageId: message.id }, select: { userId: true } })).toEqual([{ userId: firstId }]);
    await messages.edit(message.id, ownerId, '@bobby hello');
    expect(await testDb.mention.findMany({ where: { messageId: message.id }, select: { userId: true } })).toEqual([{ userId: secondId }]);
    const failure = jest.spyOn(app.get(MentionServices), 'processMentions').mockRejectedValueOnce(new Error('forced edit failure'));
    try {
      await expect(messages.edit(message.id, ownerId, '@alice changed')).rejects.toThrow('forced edit failure');
      expect((await testDb.message.findUniqueOrThrow({ where: { id: message.id } })).content).toBe('@bobby hello');
      expect(await testDb.mention.findMany({ where: { messageId: message.id }, select: { userId: true } })).toEqual([{ userId: secondId }]);
    } finally { failure.mockRestore(); }
  });
});

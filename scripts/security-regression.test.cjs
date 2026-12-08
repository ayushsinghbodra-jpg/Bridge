/* Offline handler unit tests. Nest decorators and transport are explicit test doubles.
 * These execute production TypeScript handlers and real Zod schemas, but DO NOT
 * verify Nest DI, pipes, Socket.IO room delivery, Prisma queries or transactions.
 * Run: node scripts/security-regression.test.cjs
 * Compare before: BRIDGE_SECURITY_SOURCE_DIR=/tmp/bridge-before node scripts/security-regression.test.cjs
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const cache = new Map();
const noopDecorator = () => () => {};
const httpErrors = Object.fromEntries(['ForbiddenException', 'NotFoundException', 'BadRequestException'].map(name => [name, class extends Error {}]));
const framework = new Proxy({ ...httpErrors, Logger: class { log() {} warn() {} error() {} } }, { get: (object, key) => object[key] ?? noopDecorator });
// Runs the gateway's real Socket.IO auth middleware (auth now happens before "connect").
function connectSocket(gateway, socket) {
  return new Promise((resolve, reject) => {
    let middleware;
    gateway.afterInit({ use: fn => { middleware = fn; } });
    middleware(socket, err => (err ? reject(err) : resolve()));
  });
}
function load(relative, useBefore = true) {
  const filename = path.resolve(root, relative);
  const key = filename + useBefore;
  if (cache.has(key)) return cache.get(key).exports;
  const source = process.env.BRIDGE_SECURITY_SOURCE_DIR && useBefore
    ? fs.readFileSync(path.join(process.env.BRIDGE_SECURITY_SOURCE_DIR, path.relative(root, filename)), 'utf8')
    : fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText;
  const mod = { exports: {} };
  cache.set(key, mod);
  const localRequire = name => {
    if (name.startsWith('@nestjs/')) return framework;
    if (name === '@prisma/client') return { Prisma: { PrismaClientKnownRequestError: class extends Error {} } }; // Metadata only; database calls are explicit test doubles.
    if (name === '@bridge/types') return load('packages/types/src/socket.ts', false);
    if (name === 'zod' || name === 'crypto' || name.startsWith('node:')) return require(name);
    if (name.endsWith('access-revocations')) return load('apps/server/src/common/access-revocations.ts', false);
    if (/\/(prisma|analytics|membership|mention|audit)\.service$/.test(name) || (name === './message.service' || name === './dm.service')) return new Proxy({}, { get: () => class {} });
    if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(filename), name + '.ts')), false);
    throw new Error('Unexpected dependency in isolated unit harness: ' + name);
  };
  new Function('require', 'module', 'exports', compiled)(localRequire, mod, mod.exports);
  return mod.exports;
}
const channelId = 'cl000000000000000000000001';
const userId = 'cl000000000000000000000002';
const otherId = 'cl000000000000000000000003';
const messageId = 'cl000000000000000000000004';
const calls = () => {
  const values = [];
  return Object.assign((...args) => { values.push(args); }, { values });
};
async function fixture(member = false, type = 'TEXT') {
  const { ChatGateway } = load('apps/server/src/message/message/chat.gateway.ts');
  const emitted = calls();
  const prisma = {
    user: { findUnique: async () => ({ id: userId, username: 'alice', displayName: null }) },
    channel: { findUnique: async () => ({ id: channelId, serverId: 'server', type }) },
    member: { findUnique: async () => member ? { role: 'MEMBER' } : null },
    message: { findUnique: async () => ({ id: messageId, channelId }) },
  };
  const client = { id: 'socket-1', handshake: { auth: { token: 'token' } }, join: calls(), leave: calls(), emit: calls(), disconnect: calls(), to: calls() };
  client.to = Object.assign(() => ({ emit: emitted }), { values: [] });
  const service = { edit: async () => ({ id: messageId, channelId }), delete: async () => {} };
  const gateway = new ChatGateway({ verify: () => ({ sub: userId }) }, service, prisma);
  const destinations = [];
  gateway.server = { to: room => { destinations.push(room); return { emit: emitted }; } };
  await connectSocket(gateway, client);
  return { gateway, client, prisma, emitted, destinations };
}
function cleanup(gateway) { gateway.onModuleDestroy?.(); }

test('nonmember cannot subscribe to text messages', async () => {
  const f = await fixture();
  try { await f.gateway.handleJoinChannel(f.client, { channelId }); assert.equal(f.client.join.values.length, 0); } finally { cleanup(f.gateway); }
});
test('nonmember cannot inject typing', async () => {
  const f = await fixture();
  try { await f.gateway.handleTypingStart(f.client, { channelId }); assert.equal(f.emitted.values.length, 0); } finally { cleanup(f.gateway); }
});
test('nonmember cannot join voice', async () => {
  const f = await fixture(false, 'VOICE');
  try { await f.gateway.handleVoiceJoin(f.client, { channelId }); assert.equal(f.client.join.values.length, 0); } finally { cleanup(f.gateway); }
});
test('nonmember cannot inspect voice state', async () => {
  const f = await fixture(false, 'VOICE');
  try { await f.gateway.handleVoiceGet(f.client, { channelId }); assert.equal(f.client.emit.values.filter(([event]) => event === 'voice:state').length, 0); } finally { cleanup(f.gateway); }
});
test('nonmember cannot send screen-share notifications', async () => {
  const f = await fixture(false, 'VOICE');
  try { await f.gateway.handleScreenShareStarted(f.client, { channelId }); assert.equal(f.emitted.values.length, 0); } finally { cleanup(f.gateway); }
});
test('offer requires both peers in the same authorized voice room', async () => {
  const f = await fixture(true, 'VOICE');
  try {
    f.prisma.user.findUnique = async () => ({ id: otherId, username: 'bob', displayName: null });
    await connectSocket(f.gateway, { ...f.client, id: 'socket-2' });
    await f.gateway.handleRtcOffer(f.client, { channelId, targetUserId: otherId, offer: { type: 'offer', sdp: 'sdp' } });
    assert.equal(f.destinations.length, 0);
  } finally { cleanup(f.gateway); }
});
test('editing routes to the stored channel, not a forged channel ID', async () => {
  const f = await fixture(true);
  try {
    await f.gateway.handleEditMessage(f.client, { channelId: 'cl000000000000000000000099', messageId, content: 'edit' });
    assert.deepEqual(f.destinations, [`channel:${channelId}`]);
  } finally { cleanup(f.gateway); }
});
test('malformed channel IDs are rejected before room joins', async () => {
  const f = await fixture(true);
  try { await f.gateway.handleJoinChannel(f.client, { channelId: '../bad' }); assert.equal(f.client.join.values.length, 0); } finally { cleanup(f.gateway); }
});
test('members can still join authorized channels', async () => {
  const f = await fixture(true);
  try { await f.gateway.handleJoinChannel(f.client, { channelId }); assert.deepEqual(f.client.join.values, [[`channel:${channelId}`]]); } finally { cleanup(f.gateway); }
});
test('revoking access evicts every tab before acknowledgement', async () => {
  const f = await fixture(true);
  try {
    const second = { ...f.client, id: 'socket-2', leave: calls() };
    await connectSocket(f.gateway, second);
    await f.gateway.handleJoinChannel(f.client, { channelId });
    await f.gateway.handleJoinChannel(second, { channelId });
    const { accessRevocations } = load('apps/server/src/common/access-revocations.ts', false);
    await accessRevocations.revoke('server', userId);
    assert.ok(f.client.leave.values.some(([room]) => room === `channel:${channelId}`));
    assert.ok(second.leave.values.some(([room]) => room === `channel:${channelId}`));
  } finally { cleanup(f.gateway); }
});
test('closing one tab does not lose the remaining tab during revocation', async () => {
  const f = await fixture(true);
  try {
    const second = { ...f.client, id: 'socket-2', leave: calls() };
    await connectSocket(f.gateway, second);
    await f.gateway.handleJoinChannel(second, { channelId });
    f.gateway.handleDisconnect(f.client);
    const { accessRevocations } = load('apps/server/src/common/access-revocations.ts', false);
    await accessRevocations.revoke('server', userId);
    assert.ok(second.leave.values.some(([room]) => room === `channel:${channelId}`));
  } finally { cleanup(f.gateway); }
});
test('only VOICE channels accept voice participation', async () => {
  const f = await fixture(true, 'TEXT');
  try { await f.gateway.handleVoiceJoin(f.client, { channelId }); assert.equal(f.client.join.values.length, 0); } finally { cleanup(f.gateway); }
});

async function messageFixture({ member = true, author = userId, role = 'MEMBER' } = {}) {
  const { MessageService } = load('apps/server/src/message/message/message.service.ts');
  const updates = calls();
  const prisma = {
    message: {
      findUnique: async () => ({ id: messageId, channelId, authorId: author }),
      update: async (...args) => { updates(...args); return { id: messageId, channelId, content: 'edit', replyTo: null, editedAt: new Date(), deleted: false, createdAt: new Date(), author: { id: author } }; },
    },
    member: { findUnique: async () => member ? { role } : null },
  };
  const membership = { assertMemberForChannel: async () => { if (!member) throw new Error('Membership denied'); return 'server'; } };
  const service = new MessageService(prisma, { track() {} }, membership, {});
  return { service, updates };
}
test('removed authors cannot edit old messages', async () => {
  const f = await messageFixture({ member: false });
  await assert.rejects(f.service.edit(messageId, userId, 'edit'));
  assert.equal(f.updates.values.length, 0);
});
test('removed authors cannot delete old messages', async () => {
  const f = await messageFixture({ member: false });
  await assert.rejects(f.service.delete(messageId, userId));
  assert.equal(f.updates.values.length, 0);
});
test('current moderators may delete another member\'s message', async () => {
  const f = await messageFixture({ author: otherId, role: 'MODERATOR' });
  await f.service.delete(messageId, userId);
  assert.equal(f.updates.values.length, 1);
});
test('ordinary members cannot delete another member\'s message', async () => {
  const f = await messageFixture({ author: otherId });
  await assert.rejects(f.service.delete(messageId, userId));
  assert.equal(f.updates.values.length, 0);
});

test('socket schemas bound content, IDs, descriptions and pagination', () => {
  const { socketPayloadSchemas: schemas, paginationSchema } = load('packages/types/src/socket.ts', false);
  assert.equal(schemas['message:send'].safeParse({ channelId, content: '' }).success, false);
  assert.equal(schemas['message:send'].safeParse({ channelId, content: 'a'.repeat(4001) }).success, false);
  assert.equal(schemas['message:send'].safeParse({ channelId, content: 'ok' }).success, true);
  assert.equal(schemas['dm:read'].safeParse({ conversationId: 'bad' }).success, false);
  assert.equal(schemas['rtc:offer'].safeParse({ channelId, targetUserId: otherId, offer: { type: 'answer', sdp: 'x' } }).success, false);
  for (const take of ['0', '-1', '101', 'NaN', '2.5', '1junk']) assert.equal(paginationSchema.safeParse({ take }).success, false, take);
  assert.deepEqual(paginationSchema.parse({ take: '100' }), { take: 100 });
});

async function memberFixture() {
  const { MemberService } = load('apps/server/src/server/member.service.ts');
  const creates = calls();
  const prisma = {
    server: { findUnique: async () => ({ id: 'server', visibility: 'PRIVATE', ownerId: otherId }) },
    member: { findUnique: async () => null, create: async () => { creates(); return { id: 'member', joinedAt: new Date(), user: {} }; } },
  };
  return { service: new MemberService(prisma, { track() {} }, { log() {} }, {}), creates };
}
test('private servers cannot be joined without an invite', async () => {
  const f = await memberFixture();
  await assert.rejects(f.service.join('server', userId));
  assert.equal(f.creates.values.length, 0);
});

test('DM typing requires current participation', async () => {
  const { DmGateway } = load('apps/server/src/dm/dm/dm.gateway.ts');
  const events = calls();
  const prisma = {
    user: { findUnique: async () => ({ id: userId }) },
    conversationParticipant: { findUnique: async () => null },
  };
  const client = { id: 'dm-socket', handshake: { auth: { token: 'token' } }, emit: calls(), leave: calls(), disconnect: calls(), to: () => ({ emit: events }) };
  const gateway = new DmGateway({ verify: () => ({ sub: userId }) }, {}, prisma);
  await connectSocket(gateway, client);
  await gateway.handleTypingStart(client, { conversationId: channelId });
  assert.equal(events.values.length, 0);
  cleanup(gateway);
});

function transactionFixture({ mentionFailure = false, analyticsFailure = false } = {}) {
  const { MessageService } = load('apps/server/src/message/message/message.service.ts');
  let messages = [];
  const db = {
    channel: { findUnique: async () => ({ id: channelId, serverId: 'server' }) },
    member: { findUnique: async () => ({ role: 'MEMBER' }) },
    message: {
      create: async ({ data }) => {
        const saved = { id: messageId, ...data, replyTo: null, editedAt: null, deleted: false, createdAt: new Date(), author: { id: userId } };
        messages.push(saved); return saved;
      },
    },
    $transaction: async work => {
      const before = [...messages];
      try { return await work(db); } catch (error) { messages = before; throw error; }
    },
  };
  const mentions = { processMentions: async (_content, _channel, _message, tx) => {
    if (mentionFailure) throw new Error('mention persistence failed');
    assert.equal(tx, db, 'required mention writes must use the message transaction');
    return [];
  } };
  const service = new MessageService(db, { track() { if (analyticsFailure) throw new Error('analytics unavailable'); } }, {}, mentions);
  return { service, messages: () => messages };
}
test('required mention failure rolls back message creation', async () => {
  const f = transactionFixture({ mentionFailure: true });
  await assert.rejects(f.service.send(channelId, userId, 'hello'), /mention persistence failed/);
  assert.equal(f.messages().length, 0);
});
test('message and required mentions share one transaction', async () => {
  const f = transactionFixture();
  await f.service.send(channelId, userId, 'hello');
  assert.equal(f.messages().length, 1);
});
test('optional analytics failure cannot turn a committed send into an error', async () => {
  const f = transactionFixture({ analyticsFailure: true });
  const message = await f.service.send(channelId, userId, 'hello');
  assert.equal(message.id, messageId);
  assert.equal(f.messages().length, 1);
});
test('editing replaces mention records in the same transaction', async () => {
  const { MessageService } = load('apps/server/src/message/message/message.service.ts');
  const operations = [];
  const db = {
    message: {
      findUnique: async () => ({ id: messageId, channelId, authorId: userId }),
      update: async () => { operations.push('update'); return { id: messageId, channelId, content: '@bob', replyTo: null, editedAt: new Date(), createdAt: new Date(), deleted: false, author: { id: userId } }; },
    },
    mention: { deleteMany: async () => operations.push('remove mentions') },
    $transaction: async work => work(db),
  };
  const mentions = { processMentions: async (_content, _channel, _message, tx) => { assert.equal(tx, db); operations.push('create mentions'); return [{ userId: otherId }]; } };
  const service = new MessageService(db, {}, { assertMemberForChannel: async () => 'server' }, mentions);
  const message = await service.edit(messageId, userId, '@bob');
  assert.deepEqual(operations, ['update', 'remove mentions', 'create mentions']);
  assert.deepEqual(message.mentionedUserIds, [otherId]);
});

test('only one concurrent claimant can take the last invite use', async () => {
  const { InviteService } = load('apps/server/src/server/invite.service.ts');
  let uses = 0;
  const members = [];
  const db = {
    invite: {
      findUnique: async () => ({ id: 'invite', serverId: 'server', maxUses: 1, uses, expiresAt: null }),
      update: async () => { uses++; return {}; },
    },
    member: {
      findUnique: async () => null,
      create: async ({ data }) => { const member = { id: data.userId, ...data, joinedAt: new Date(), user: {} }; members.push(member); return member; },
    },
    $executeRaw: async (sql, ...parameters) => {
      assert.ok(sql.join('?').includes('"uses" < "max_uses"'));
      assert.deepEqual(parameters, ['invite']);
      if (uses >= 1) return 0;
      uses++; return 1;
    },
    $transaction: async work => Array.isArray(work) ? Promise.all(work) : work(db),
  };
  const service = new InviteService(db, { track() {} }, { log() {} });
  const results = await Promise.allSettled([service.useInvite('code', userId), service.useInvite('code', otherId)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(members.length, 1);
  assert.equal(uses, 1);
});

test('authorized voice peers can signal, but a non-owning tab cannot', async () => {
  const f = await fixture(true, 'VOICE');
  try {
    f.prisma.user.findUnique = async () => ({ id: otherId, username: 'bob', displayName: null });
    const target = { ...f.client, id: 'socket-2' };
    await connectSocket(f.gateway, target);
    await f.gateway.handleVoiceJoin(f.client, { channelId });
    await f.gateway.handleVoiceJoin(target, { channelId });
    f.destinations.length = 0;
    const payload = { channelId, targetUserId: otherId, offer: { type: 'offer', sdp: 'sdp' } };
    await f.gateway.handleRtcOffer(f.client, payload);
    assert.deepEqual(f.destinations, ['socket-2']);
    f.prisma.user.findUnique = async () => ({ id: userId, username: 'alice', displayName: null });
    const unrelatedTab = { ...f.client, id: 'socket-3' };
    await connectSocket(f.gateway, unrelatedTab);
    f.destinations.length = 0;
    await f.gateway.handleRtcOffer(unrelatedTab, payload);
    assert.deepEqual(f.destinations, []);
  } finally { cleanup(f.gateway); }
});

test('voice signaling rechecks target membership rather than trusting cached presence', async () => {
  const f = await fixture(true, 'VOICE');
  try {
    f.prisma.user.findUnique = async () => ({ id: otherId, username: 'bob', displayName: null });
    const target = { ...f.client, id: 'socket-2' };
    await connectSocket(f.gateway, target);
    await f.gateway.handleVoiceJoin(f.client, { channelId });
    await f.gateway.handleVoiceJoin(target, { channelId });
    f.prisma.member.findUnique = async ({ where }) => where.userId_serverId.userId === otherId ? null : { role: 'MEMBER' };
    f.destinations.length = 0;
    await f.gateway.handleRtcOffer(f.client, { channelId, targetUserId: otherId, offer: { type: 'offer', sdp: 'sdp' } });
    assert.deepEqual(f.destinations, []);
  } finally { cleanup(f.gateway); }
});

test('removing a DM participant immediately evicts their subscribed connection', async () => {
  const { DmGateway } = load('apps/server/src/dm/dm/dm.gateway.ts');
  const { DmService } = load('apps/server/src/dm/dm/dm.service.ts');
  const db = {
    user: { findUnique: async () => ({ id: userId }) },
    conversation: { findUnique: async () => ({ id: channelId, type: 'GROUP_DM' }) },
    conversationParticipant: { findUnique: async () => ({ id: 'participant' }), count: async () => 3, delete: async () => ({}) },
  };
  const client = { id: 'dm-socket', handshake: { auth: { token: 'token' } }, emit: calls(), join: calls(), leave: calls(), disconnect: calls() };
  const gateway = new DmGateway({ verify: () => ({ sub: userId }) }, {}, db);
  try {
    await connectSocket(gateway, client);
    await gateway.handleConversationJoin(client, { conversationId: channelId });
    const service = new DmService(db, {});
    await service.removeParticipant(channelId, otherId, userId);
    assert.ok(client.leave.values.some(([room]) => room === `conversation:${channelId}`));
  } finally { cleanup(gateway); }
});

const cursorCases = [
  { name: 'channel history', file: 'message/message/message', exported: 'MessageService', delegate: 'message', field: 'channelId', value: channelId,
    invoke: (service, cursor) => service.list(channelId, userId, cursor) },
  { name: 'DM history', file: 'dm/dm/dm', exported: 'DmService', delegate: 'directMessage', field: 'conversationId', value: channelId,
    invoke: (service, cursor) => service.listMessages(channelId, userId, cursor) },
  { name: 'pins', file: 'pinning/pinning', exported: 'PinningService', delegate: 'pinnedMessage', field: 'channelId', value: channelId,
    invoke: (service, cursor) => service.listPinned(channelId, userId, cursor) },
  { name: 'audit logs', file: 'audit/audit', exported: 'AuditLogService', delegate: 'auditLog', field: 'serverId', value: 'server',
    invoke: (service, cursor) => service.list('server', userId, cursor) },
  { name: 'server discovery', file: 'server/server', exported: 'ServerService', delegate: 'server', field: 'visibility', value: 'PUBLIC',
    invoke: (service, cursor) => service.listPublic(cursor) },
];
function cursorFixture(config, anchor) {
  const Service = load(`apps/server/src/${config.file}.service.ts`)[config.exported];
  let reads = 0;
  let queries = 0;
  const db = {
    [config.delegate]: {
      findUnique: async () => { reads++; return anchor; },
      findMany: async () => { queries++; return []; },
    },
    member: { findUnique: async () => ({ role: 'OWNER' }) },
    conversationParticipant: { findUnique: async () => ({ id: 'participant' }) },
  };
  const membership = { assertMemberForChannel: async () => 'server' };
  const service = new Service(db, {}, membership, {});
  return { service, reads: () => reads, queries: () => queries };
}
for (const config of cursorCases) {
  test(`${config.name}: rejects a missing cursor before querying a page`, async () => {
    const f = cursorFixture(config, null);
    await assert.rejects(config.invoke(f.service, messageId), /cursor/i);
    assert.equal(f.queries(), 0);
  });
  test(`${config.name}: rejects a cursor from another resource scope`, async () => {
    const f = cursorFixture(config, { [config.field]: config.field === 'visibility' ? 'PRIVATE' : 'other-resource' });
    await assert.rejects(config.invoke(f.service, messageId), /cursor/i);
    assert.equal(f.queries(), 0);
  });
  test(`${config.name}: accepts an existing cursor in its own scope`, async () => {
    const f = cursorFixture(config, { [config.field]: config.value });
    await config.invoke(f.service, messageId);
    assert.equal(f.reads(), 1);
    assert.equal(f.queries(), 1);
  });
  test(`${config.name}: first page needs no cursor lookup`, async () => {
    const f = cursorFixture(config, null);
    await config.invoke(f.service, undefined);
    assert.equal(f.reads(), 0);
    assert.equal(f.queries(), 1);
  });
}

function pinFixture(storedChannel = channelId) {
  const { PinningService } = load('apps/server/src/pinning/pinning.service.ts');
  const actor = { id: userId, username: 'alice', displayName: 'Alice', avatarUrl: null };
  const record = {
    id: 'pin-record', channelId: storedChannel, messageId, pinnedBy: userId, pinnedByUser: actor, createdAt: new Date(),
    message: { id: messageId, content: 'Pinned', createdAt: new Date(), author: actor },
  };
  let deletions = 0;
  const verifyInclude = include => {
    assert.ok(include.pinnedByUser, 'include must select the pinnedByUser relation');
    assert.equal(include.pinnedBy, undefined, 'pinnedBy is a scalar, not a Prisma relation');
  };
  const db = {
    member: { findUnique: async () => ({ role: 'OWNER' }) },
    message: { findUnique: async () => ({ id: messageId, channelId, deleted: false }) },
    pinnedMessage: {
      count: async () => 0,
      findUnique: async () => record,
      create: async ({ data, include }) => { verifyInclude(include); assert.equal(data.pinnedBy, userId); return record; },
      findMany: async ({ include }) => { verifyInclude(include); return [record]; },
      delete: async ({ where, include }) => { deletions++; verifyInclude(include); assert.equal(where.id, record.id); return record; },
    },
  };
  const service = new PinningService(db, { track() {} }, { assertMemberForChannel: async () => 'server' });
  return { service, actor, deletions: () => deletions };
}
test('pin creation uses the Prisma user relation and preserves the public response', async () => {
  const f = pinFixture();
  const pin = await f.service.pin(channelId, messageId, userId);
  assert.deepEqual(pin.pinnedBy, f.actor);
});
test('pin listing maps the Prisma user relation to its public author field', async () => {
  const f = pinFixture();
  const page = await f.service.listPinned(channelId, userId);
  assert.deepEqual(page.messages[0].pinnedBy, f.actor);
});
test('unpin deletes the authorized stored pin and returns its user', async () => {
  const f = pinFixture();
  const pin = await f.service.unpin(channelId, messageId, userId);
  assert.deepEqual(pin.pinnedBy, f.actor);
  assert.equal(f.deletions(), 1);
});
test('moderation permissions in one channel cannot unpin a message in another', async () => {
  const f = pinFixture('another-channel');
  await assert.rejects(f.service.unpin(channelId, messageId, userId));
  assert.equal(f.deletions(), 0);
});

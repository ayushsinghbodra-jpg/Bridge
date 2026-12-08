import { ChatGateway } from "./chat.gateway";

const channelId = "cl000000000000000000000001";
const userId = "cl000000000000000000000002";

// Gateway boundary tests: real handlers, mocked persistence and Socket.IO transport.
// The database-backed suite additionally exercises real room delivery.
describe("ChatGateway security boundary", () => {
  let gateway: ChatGateway;
  let prisma: any;
  let client: any;
  let transport: any;
  // Runs the gateway's real Socket.IO auth middleware for a client.
  const connect = (socket: unknown) =>
    new Promise<void>((resolve, reject) => {
      let middleware!: (s: unknown, next: (err?: Error) => void) => void;
      gateway.afterInit({ use: (fn: typeof middleware) => (middleware = fn) } as any);
      middleware(socket, (err) => (err ? reject(err) : resolve()));
    });

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: userId, username: "alice", displayName: null }) },
      channel: { findUnique: jest.fn().mockResolvedValue({ id: channelId, serverId: "server", type: "TEXT" }) },
      member: { findUnique: jest.fn().mockResolvedValue(null) },
      message: { findUnique: jest.fn() },
    };
    client = {
      id: "socket-1", handshake: { auth: { token: "token" } },
      join: jest.fn(), leave: jest.fn(), emit: jest.fn(), disconnect: jest.fn(),
      to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    };
    transport = { to: jest.fn().mockReturnValue({ emit: jest.fn() }) };
    gateway = new ChatGateway({ verify: () => ({ sub: userId }) } as any, {} as any, prisma);
    gateway.server = transport;
    await connect(client);
  });

  afterEach(() => gateway.onModuleDestroy());

  it("does not subscribe a nonmember to a private channel", async () => {
    await gateway.handleJoinChannel(client, { channelId });
    expect(client.join).not.toHaveBeenCalled();
  });

  it("does not emit typing for a nonmember", async () => {
    await gateway.handleTypingStart(client, { channelId });
    expect(client.to).not.toHaveBeenCalled();
  });

  it("does not let a nonmember join voice", async () => {
    prisma.channel.findUnique.mockResolvedValue({ id: channelId, serverId: "server", type: "VOICE" });
    await gateway.handleVoiceJoin(client, { channelId });
    expect(client.join).not.toHaveBeenCalled();
    expect(transport.to).not.toHaveBeenCalled();
  });

  it("does not disclose voice state to a nonmember", async () => {
    await gateway.handleVoiceGet(client, { channelId });
    expect(client.emit.mock.calls.some(([event]: string[]) => event === "voice:state")).toBe(false);
  });

  it("does not relay an offer between users outside an authorized voice room", async () => {
    const target = { ...client, id: "socket-2", handshake: { auth: { token: "other" } } };
    prisma.user.findUnique.mockResolvedValue({ id: "cl000000000000000000000003", username: "bob", displayName: null });
    await connect(target);
    await gateway.handleRtcOffer(client, {
      channelId, targetUserId: "cl000000000000000000000003", offer: { type: "offer", sdp: "sdp" },
    });
    expect(transport.to).not.toHaveBeenCalled();
  });

  it("checks the stored message channel before broadcasting edits", async () => {
    prisma.message.findUnique.mockResolvedValue({ id: "cl000000000000000000000004", channelId });
    prisma.member.findUnique.mockResolvedValue({ role: "MEMBER" });
    const edited = { id: "cl000000000000000000000004", channelId, content: "changed" };
    (gateway as any).messageService.edit = jest.fn().mockResolvedValue(edited);
    await gateway.handleEditMessage(client, { messageId: edited.id, channelId: "cl000000000000000000000099", content: "changed" });
    expect(transport.to).toHaveBeenCalledWith(`channel:${channelId}`);
    expect(transport.to).not.toHaveBeenCalledWith("channel:cl000000000000000000000099");
  });
});

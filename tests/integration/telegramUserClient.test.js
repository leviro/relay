import { jest } from "@jest/globals";
import { clearCollections, startMongo } from "./harness.js";

/**
 * The Telegram personal account, without a Telegram account.
 *
 * `teleproto` is the boundary and the only thing replaced. Nothing here
 * reimplements MTProto or pretends to speak it — the double records what the
 * library was asked to do and answers with the shapes it returns, which is
 * exactly the seam `services/whatsapp.js` is tested through for Baileys.
 *
 * What is being tested is our code around that seam, and it carries more than
 * it looks:
 *
 *  - **A session string is a bearer credential for the whole account.** It is
 *    encrypted at rest and must never appear in a status payload, a broadcast
 *    or an error. Several tests exist only to hold that.
 *  - **The login is a three-step state machine** with a five-minute window and
 *    a 2FA branch, and every step can be entered out of order by a page
 *    reload.
 *  - **A peer is not a chat id.** MTProto addresses a chat by an
 *    `InputPeer` carrying an access hash, which this app stores and rebuilds;
 *    getting that wrong sends to the wrong conversation or to none.
 *  - **A video needs its measurements**, and the option that carries them is
 *    spelled `supportStreaming` — the extra "s" is a silent no-op.
 *
 * MongoDB is real because the session document and the chat directory are
 * where all of that is persisted.
 */

/** Every MTProto constructor the service uses, recorded rather than modelled. */
class ApiObject {
  constructor(className, fields = {}) {
    Object.assign(this, fields);
    this.className = className;
  }
}

/**
 * `Api` as the service uses it: `new Api.auth.SignIn(…)`,
 * `new Api[storedClassName](…)`, `new Api.DocumentAttributeVideo(…)`.
 *
 * A Proxy rather than a hand-written list, because the class names come from
 * stored data (`deserializeInputPeer`) and from a lookup table, so any list
 * here would be a second copy of the service's own — and would silently pass
 * when the service started using a name it did not contain.
 */
const namespace = (prefix) =>
  new Proxy(
    {},
    {
      get(_target, name) {
        if (typeof name !== "string") return undefined;
        if (!prefix && (name === "auth" || name === "account")) {
          return namespace(`${name}.`);
        }
        return class extends ApiObject {
          constructor(fields) {
            super(`${prefix}${name}`, fields);
          }
        };
      },
    },
  );

const Api = namespace("");

/** The library double's state, reset per test. */
let clients = [];
let behaviour = {};

class FakeStringSession {
  constructor(value = "") {
    this.value = value;
  }
  save() {
    return this.value || "SESSION-STRING-DO-NOT-LEAK";
  }
}

class FakeTelegramClient {
  constructor(session, apiId, apiHash, options) {
    this.session = session;
    this.apiId = apiId;
    this.apiHash = apiHash;
    this.options = options;
    this.connected = false;
    this.disconnected = false;
    this.invocations = [];
    this.sent = [];
    clients.push(this);
  }
  async connect() {
    if (behaviour.connectFails)
      throw new Error("Connection to Telegram failed");
    this.connected = true;
  }
  async disconnect() {
    this.disconnected = true;
    this.connected = false;
  }
  async isUserAuthorized() {
    return behaviour.authorized ?? true;
  }
  async sendCode(credentials, phoneNumber) {
    this.sendCodeArgs = { credentials, phoneNumber };
    if (behaviour.sendCodeFails) throw new Error("PHONE_NUMBER_INVALID");
    return { phoneCodeHash: "hash-abc" };
  }
  async invoke(request) {
    this.invocations.push(request);
    const handler = behaviour.invoke?.[request.className];
    if (handler) return handler(request);
    return {};
  }
  async signInWithPassword(_credentials, { password }) {
    this.passwordUsed = await password();
    if (behaviour.passwordFails) {
      const error = new Error("PASSWORD_HASH_INVALID");
      error.errorMessage = "PASSWORD_HASH_INVALID";
      throw error;
    }
    return behaviour.user ?? USER;
  }
  async getDialogs(options) {
    this.dialogOptions = options;
    return behaviour.dialogs ?? [];
  }
  async sendMessage(peer, options) {
    this.sent.push({ peer, options });
    if (behaviour.sendFails) throw new Error("CHAT_WRITE_FORBIDDEN");
    return { id: 4242 };
  }
  async getEntity() {
    return behaviour.entity ?? { className: "User", id: 1 };
  }
}

const USER = {
  id: 777001,
  phone: "201000000001",
  username: "operator",
  firstName: "Sara",
  lastName: null,
};

jest.unstable_mockModule("teleproto", () => ({
  Api,
  Logger: class {
    constructor(level) {
      this.level = level;
    }
  },
  sessions: { StringSession: FakeStringSession },
  TelegramClient: FakeTelegramClient,
}));
jest.unstable_mockModule("teleproto/extensions/Logger.js", () => ({
  LogLevel: { WARN: "warn" },
}));

let mongo;
let telegram;
let TelegramUserChat;
let session;
let encryptSessionString;

beforeAll(async () => {
  mongo = await startMongo();
  // The service reads `config.telegram` at call time, so setting it here is
  // enough — and a run without them is one of the cases under test.
  const { config } = await import("../../src/lib/config.js");
  config.telegram = { ...config.telegram, apiId: 12345, apiHash: "hash" };

  telegram = await import("../../src/services/telegramUserClient.js");
  ({ TelegramUserChat } = await import("../../src/models/TelegramUserChat.js"));
  session = await import("../../src/models/TelegramUserSession.js");
  ({ encryptSessionString } = await import(
    "../../src/lib/telegramSessionCrypto.js"
  ));
}, 120_000);

afterAll(async () => {
  await telegram?.disconnectTelegramUserClient().catch(() => {});
  await mongo?.stop();
});

beforeEach(async () => {
  await clearCollections();
  clients = [];
  behaviour = {};
  telegram.setTelegramUserBroadcaster(null);
  // Every test starts disconnected; the service keeps the live client in
  // module scope and a leftover one would make the next test pass for free.
  await telegram.disconnectTelegramUserClient();
});

/** Sign in far enough that the service holds a live client. */
async function connect() {
  behaviour.invoke = { "auth.SignIn": () => ({ user: USER }) };
  await telegram.startLogin("+201000000001");
  return telegram.submitCode("11111");
}

describe("resuming a saved session", () => {
  test("a stored session is decrypted, connected and published", async () => {
    await session.updateTelegramUserSession({
      encryptedSession: encryptSessionString("STORED-SESSION"),
      username: "operator",
      phoneNumber: "+201000000001",
    });
    const events = [];
    telegram.setTelegramUserBroadcaster(async (event) => events.push(event));

    await telegram.initTelegramUserClient();

    expect(clients).toHaveLength(1);
    expect(clients[0].session.value).toBe("STORED-SESSION");
    expect(clients[0].connected).toBe(true);
    expect(events[0]).toMatchObject({ connected: true, username: "operator" });
  });

  test("a revoked session is cleared rather than left looking connected", async () => {
    // Telegram lets the operator end a session from their phone. Keeping the
    // row would show "connected" over a client that can do nothing.
    await session.updateTelegramUserSession({
      encryptedSession: encryptSessionString("REVOKED"),
    });
    behaviour.authorized = false;

    await telegram.initTelegramUserClient();

    expect(clients[0].disconnected).toBe(true);
    // `$unset`, so the field is gone rather than blanked — either way there is
    // nothing left to resume with.
    expect(
      (await session.getTelegramUserSession())?.encryptedSession,
    ).toBeFalsy();
    expect(await telegram.getStatus()).toEqual({ connected: false });
  });

  test("no stored session means no connection attempt at all", async () => {
    await telegram.initTelegramUserClient();
    expect(clients).toHaveLength(0);
  });

  test("a failure to resume never throws — the worker still boots", async () => {
    // Mirrors `initWhatsApp`: a resume failure leaves the account
    // disconnected until the operator logs in again, it does not take the
    // process down with it.
    await session.updateTelegramUserSession({
      encryptedSession: encryptSessionString("STORED"),
    });
    behaviour.connectFails = true;

    await expect(telegram.initTelegramUserClient()).resolves.toBeUndefined();
    expect(await telegram.getStatus()).toEqual({ connected: false });
  });

  test("an unreadable stored session does not crash the boot", async () => {
    // A changed `SESSION_SECRET`. Decryption throws, and the catch is what
    // keeps this from being a boot loop.
    await session.updateTelegramUserSession({
      encryptedSession: "not-real-ciphertext",
    });
    await expect(telegram.initTelegramUserClient()).resolves.toBeUndefined();
  });
});

describe("logging in", () => {
  test("a code is requested for the number, and a client is left pending", async () => {
    await expect(telegram.startLogin("  +201000000001 ")).resolves.toEqual({
      sent: true,
      phoneNumber: "+201000000001",
    });

    expect(clients[0].sendCodeArgs.phoneNumber).toBe("+201000000001");
    expect(clients[0].sendCodeArgs.credentials).toEqual({
      apiId: 12345,
      apiHash: "hash",
    });
    expect(await telegram.getStatus()).toMatchObject({
      connected: false,
      pending: true,
      phoneNumber: "+201000000001",
    });
  });

  test("an empty number is refused before a client is created", async () => {
    await expect(telegram.startLogin("   ")).rejects.toThrow(
      /phone number is required/i,
    );
    expect(clients).toHaveLength(0);
  });

  test("a refused code request disconnects rather than leaking the client", async () => {
    // Otherwise every failed attempt leaves a live MTProto socket behind, and
    // an operator mistyping their number four times leaves four.
    behaviour.sendCodeFails = true;
    await expect(telegram.startLogin("+201000000001")).rejects.toThrow(
      /PHONE_NUMBER_INVALID/,
    );
    expect(clients[0].disconnected).toBe(true);
  });

  test("starting again abandons the previous attempt", async () => {
    await telegram.startLogin("+201000000001");
    await telegram.startLogin("+201000000002");

    expect(clients).toHaveLength(2);
    expect(clients[0].disconnected).toBe(true);
    expect(clients[1].disconnected).toBe(false);
  });

  test("the code signs in, stores the session and reports the profile", async () => {
    const events = [];
    telegram.setTelegramUserBroadcaster(async (event) => events.push(event));

    await expect(connect()).resolves.toEqual({
      connected: true,
      phoneNumber: "+201000000001",
      username: "operator",
      firstName: "Sara",
      lastName: null,
    });

    const stored = await session.getTelegramUserSession();
    expect(stored.isActive).toBe(true);
    expect(stored.userId).toBe("777001");
    expect(events.at(-1)).toMatchObject({ connected: true });
  });

  test("a code submitted with no login in progress says so", async () => {
    // What a page reload mid-login looks like. A generic failure would send
    // the operator looking for a Telegram problem that is not there.
    await expect(telegram.submitCode("11111")).rejects.toThrow(
      /no telegram login in progress/i,
    );
  });

  test("two-factor authentication is reported as a step, not a failure", async () => {
    behaviour.invoke = {
      "auth.SignIn": () => {
        const error = new Error("SESSION_PASSWORD_NEEDED");
        error.errorMessage = "SESSION_PASSWORD_NEEDED";
        throw error;
      },
      "account.GetPassword": () => ({ hint: "the usual one" }),
    };
    await telegram.startLogin("+201000000001");

    await expect(telegram.submitCode("11111")).resolves.toEqual({
      needsPassword: true,
      hint: "the usual one",
    });
    // Still pending: the same client has to carry the password step.
    expect(await telegram.getStatus()).toMatchObject({ pending: true });
  });

  test("any other sign-in error is surfaced, not swallowed", async () => {
    behaviour.invoke = {
      "auth.SignIn": () => {
        const error = new Error("PHONE_CODE_INVALID");
        error.errorMessage = "PHONE_CODE_INVALID";
        throw error;
      },
    };
    await telegram.startLogin("+201000000001");
    await expect(telegram.submitCode("00000")).rejects.toThrow(
      /PHONE_CODE_INVALID/,
    );
  });

  test("a number with no Telegram account is named as such", async () => {
    behaviour.invoke = { "auth.SignIn": () => ({}) };
    await telegram.startLogin("+201000000001");

    await expect(telegram.submitCode("11111")).rejects.toThrow(
      /no telegram account yet/i,
    );
  });

  test("the password completes the login", async () => {
    await telegram.startLogin("+201000000001");
    await expect(telegram.submitPassword("hunter2")).resolves.toMatchObject({
      connected: true,
      username: "operator",
    });
    expect(clients[0].passwordUsed).toBe("hunter2");
  });

  test("a password with no login in progress says so", async () => {
    await expect(telegram.submitPassword("hunter2")).rejects.toThrow(
      /no telegram login in progress/i,
    );
  });

  test("a wrong password is reported rather than completing", async () => {
    behaviour.passwordFails = true;
    await telegram.startLogin("+201000000001");

    await expect(telegram.submitPassword("wrong")).rejects.toThrow(
      /PASSWORD_HASH_INVALID/,
    );
    expect((await session.getTelegramUserSession())?.isActive).toBeFalsy();
  });
});

describe("the session string never leaves", () => {
  test("it is stored as ciphertext, not as itself", async () => {
    await connect();
    const stored = await session.getTelegramUserSession();
    expect(stored.encryptedSession).not.toContain("SESSION-STRING");
    expect(stored.encryptedSession).toBeTruthy();
  });

  test("nor does it reach a status payload", async () => {
    await connect();
    const status = await telegram.getStatus();
    expect(JSON.stringify(status)).not.toContain("SESSION-STRING");
    expect(Object.keys(status)).not.toContain("encryptedSession");
  });

  test("nor a broadcast", async () => {
    // The broadcast is re-emitted to every connected browser over Socket.IO.
    const events = [];
    telegram.setTelegramUserBroadcaster(async (event) => events.push(event));
    await connect();

    expect(JSON.stringify(events)).not.toContain("SESSION-STRING");
    expect(JSON.stringify(events)).not.toContain("hash-abc");
  });

  test("nor a listing of chats", async () => {
    await connect();
    await TelegramUserChat.create({
      chatId: "-100",
      type: "channel",
      title: "Announcements",
      inputPeer: {
        className: "InputPeerChannel",
        channelId: "100",
        accessHash: "9",
      },
    });

    const listed = await telegram.listUserChats();
    // The access hash is a per-account credential for that peer. It is stored
    // because sending needs it and is not something a browser ever needs.
    expect(JSON.stringify(listed)).not.toContain("accessHash");
    expect(JSON.stringify(listed)).not.toContain("9");
    expect(listed[0]).toMatchObject({
      chatId: "-100",
      type: "channel",
      title: "Announcements",
      isBot: false,
      unreadCount: 0,
    });
    // Exactly these keys, so a future field cannot ride out with them.
    expect(Object.keys(listed[0]).sort()).toEqual([
      "chatId",
      "isBot",
      "title",
      "type",
      "unreadCount",
      "username",
    ]);
  });
});

describe("ending a session", () => {
  test("logging out tells Telegram, drops the client and clears the row", async () => {
    await connect();
    const [live] = clients;

    await expect(telegram.logout()).resolves.toEqual({ loggedOut: true });

    expect(live.invocations.at(-1).className).toBe("auth.LogOut");
    expect(live.disconnected).toBe(true);
    expect(
      (await session.getTelegramUserSession())?.encryptedSession,
    ).toBeFalsy();
    expect(await telegram.getStatus()).toEqual({ connected: false });
  });

  test("a shutdown closes the transport and keeps the session", async () => {
    // The distinction that matters on every worker restart: disconnecting is
    // not logging out, exactly as ending the Baileys socket is not deleting
    // its WhatsApp credentials.
    await connect();
    const [live] = clients;

    await telegram.disconnectTelegramUserClient();

    expect(live.disconnected).toBe(true);
    expect(live.invocations.map((call) => call.className)).not.toContain(
      "auth.LogOut",
    );
    expect(
      (await session.getTelegramUserSession())?.encryptedSession,
    ).toBeTruthy();
  });

  test("a shutdown mid-login abandons the pending client", async () => {
    await telegram.startLogin("+201000000001");
    await telegram.disconnectTelegramUserClient();

    expect(clients[0].disconnected).toBe(true);
    expect(await telegram.getStatus()).toEqual({ connected: false });
  });

  test("logging out when nothing is connected is not an error", async () => {
    await expect(telegram.logout()).resolves.toEqual({ loggedOut: true });
  });
});

describe("addressing a chat", () => {
  test("every operation refuses when the account is not connected", async () => {
    for (const call of [
      () => telegram.syncDialogs(),
      () => telegram.sendUserMessage({ chatId: "1", text: "hi" }),
      () => telegram.fetchUserChatProfile("1"),
    ]) {
      await expect(call()).rejects.toThrow(/not connected/i);
    }
  });

  test("a peer is rebuilt from the stored access hash, not from the id", async () => {
    // MTProto addresses a chat by an `InputPeer` carrying an access hash the
    // account was given when it first saw the peer. A chat id alone cannot
    // address anything, which is why the directory stores the whole thing.
    await connect();
    await TelegramUserChat.create({
      chatId: "-1001",
      type: "channel",
      title: "Ops",
      inputPeer: {
        className: "InputPeerChannel",
        channelId: "1001",
        accessHash: "123456789012345",
      },
    });

    await telegram.sendUserMessage({ chatId: "-1001", text: "hello" });

    const { peer } = clients[0].sent[0];
    expect(peer.className).toBe("InputPeerChannel");
    expect(peer.channelId.toString()).toBe("1001");
    // Through big-integer, because an access hash exceeds Number's safe range
    // and rounding one addresses a different peer or none.
    expect(peer.accessHash.toString()).toBe("123456789012345");
  });

  test("an unsynced chat is named as such rather than failing obscurely", async () => {
    await connect();
    await expect(
      telegram.sendUserMessage({ chatId: "-999", text: "hi" }),
    ).rejects.toThrow(/sync your chats again/i);
  });

  test("syncing stores one row per dialog, keyed on the chat id", async () => {
    await connect();
    behaviour.dialogs = [
      {
        id: 111,
        isUser: true,
        title: "Sara",
        entity: { username: "sara", bot: false },
        inputEntity: {
          className: "InputPeerUser",
          userId: { toString: () => "111" },
          accessHash: { toString: () => "5" },
        },
        unreadCount: 3,
      },
      {
        id: -1002,
        isChannel: true,
        title: "Ops",
        entity: { username: null },
        inputEntity: {
          className: "InputPeerChannel",
          channelId: { toString: () => "1002" },
          accessHash: { toString: () => "6" },
        },
        unreadCount: 0,
      },
      // Filtered out: a dialog with no id cannot be addressed later.
      { title: "Broken", inputEntity: { className: "InputPeerEmpty" } },
    ];

    await expect(telegram.syncDialogs()).resolves.toEqual({ count: 3 });

    const rows = await TelegramUserChat.find({}).sort({ chatId: 1 }).lean();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.chatId).sort()).toEqual(["-1002", "111"]);
    const person = rows.find((row) => row.chatId === "111");
    expect(person).toMatchObject({
      type: "user",
      title: "Sara",
      unreadCount: 3,
    });
    expect(person.inputPeer).toMatchObject({
      className: "InputPeerUser",
      userId: "111",
      accessHash: "5",
    });
  });

  test("syncing twice updates rather than duplicating", async () => {
    // `bulkWrite` upserts on the chat id. Inserting instead would double the
    // picker's contents on every sync.
    await connect();
    behaviour.dialogs = [
      {
        id: 111,
        isUser: true,
        title: "Sara",
        entity: {},
        inputEntity: {
          className: "InputPeerUser",
          userId: { toString: () => "111" },
        },
        unreadCount: 1,
      },
    ];
    await telegram.syncDialogs();
    behaviour.dialogs[0].title = "Sara Ahmed";
    behaviour.dialogs[0].unreadCount = 9;
    await telegram.syncDialogs();

    const rows = await TelegramUserChat.find({}).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Sara Ahmed", unreadCount: 9 });
  });
});

describe("sending as the operator", () => {
  beforeEach(async () => {
    await connect();
    await TelegramUserChat.create({
      chatId: "-1001",
      type: "channel",
      title: "Ops",
      inputPeer: {
        className: "InputPeerChannel",
        channelId: "1001",
        accessHash: "7",
      },
    });
  });

  const send = (overrides) =>
    telegram.sendUserMessage({ chatId: "-1001", ...overrides });

  test("canonical markdown becomes plain text plus entity spans", async () => {
    // Not Telegram's markdown: the app stores one canonical form and renders
    // per platform, and MTProto takes structural entities rather than a
    // marked-up string — so the same stored draft goes to the bot and to the
    // personal account without being escaped twice or not at all.
    await send({ text: "**bold** and __italic__" });

    const { options } = clients[0].sent[0];
    expect(options.message).toBe("bold and italic");
    expect(
      options.formattingEntities.map((entity) => entity.className),
    ).toEqual(["MessageEntityBold", "MessageEntityItalic"]);
    expect(options.formattingEntities[0]).toMatchObject({
      offset: 0,
      length: 4,
    });
  });

  test("a code block carries its language", async () => {
    await send({ text: "```js\nconst a = 1;\n```" });

    const [entity] = clients[0].sent[0].options.formattingEntities;
    expect(entity.className).toBe("MessageEntityPre");
    expect(entity.language).toBe("js");
  });

  test("the message id comes back", async () => {
    await expect(send({ text: "hi" })).resolves.toEqual({ messageId: 4242 });
  });

  test("a document is forced, so a PDF does not arrive as a preview", async () => {
    await send({
      text: "",
      mediaPath: "/tmp/report.pdf",
      mediaType: "document",
    });

    const { options } = clients[0].sent[0];
    expect(options.file).toBe("/tmp/report.pdf");
    expect(options.forceDocument).toBe(true);
  });

  test("an image is not forced to a document", async () => {
    await send({ mediaPath: "/tmp/photo.png", mediaType: "image" });
    expect(clients[0].sent[0].options.forceDocument).toBe(false);
  });

  test("a video declares streaming with the spelling that is not a no-op", async () => {
    // `sendMessage` takes **`supportStreaming`** and forwards it to
    // `sendFile`'s `supportsStreaming`. The extra "s" here is accepted
    // silently and the clip plays only after a full download.
    await send({ mediaPath: "/tmp/clip.mp4", mediaType: "video" });

    const { options } = clients[0].sent[0];
    expect(options.supportStreaming).toBe(true);
    expect(options.supportsStreaming).toBeUndefined();
  });

  test("a video whose header cannot be read degrades rather than lying", async () => {
    // A zeroed `DocumentAttributeVideo` is worse than none: Telegram will not
    // generate a preview for something declared one pixel wide, so the
    // recipient gets a grey box with a download arrow.
    await send({ mediaPath: "/tmp/not-an-mp4.mp4", mediaType: "video" });
    expect(clients[0].sent[0].options.attributes).toBeUndefined();
  });

  test("a provider refusal reaches the caller", async () => {
    // The queue needs the throw: a send that reported success would mark the
    // recipient delivered and never retry.
    behaviour.sendFails = true;
    await expect(send({ text: "hi" })).rejects.toThrow(/CHAT_WRITE_FORBIDDEN/);
  });
});

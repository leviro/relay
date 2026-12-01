import { jest } from "@jest/globals";

/**
 * Characterization tests for every WhatsApp send path.
 *
 * These describe what the service does **today**, so the connection lifecycle
 * and the send adapters can be moved out of a 1,800-line module without
 * anybody having to guess whether a payload changed. They are deliberately
 * specific about the object handed to `socket.sendMessage`, because that
 * object *is* the message: a dropped `mimetype`, a `ptt` that became `false`
 * or a `fileName` that stopped being set are all invisible to every other
 * test in this repository and instantly visible to a recipient.
 *
 * Nothing here needs a WhatsApp account. Baileys is replaced at the module
 * boundary with a socket that records what it was asked to send, and the real
 * service code — connection state, generation checks, status handling, the
 * newsletter path — runs against it.
 *
 * One trap this exists to catch: the service uses Baileys' `generateThumbnail`
 * and `getAudioDuration`, and this repository exports functions with the same
 * names and different signatures (`lib/audioConverter.js` takes a path where
 * Baileys takes a buffer). Swapping them is a one-word edit that no other test
 * would notice.
 */

// ── The socket ───────────────────────────────────────────────────────────────

/** Every `sendMessage` call, in order. */
const sent = [];
/** Every raw `relayMessage` call — the interactive path uses it. */
const relayed = [];
/** Every node emitted with `sendNode` — the newsletter path uses it. */
const nodes = [];

let socketHandlers = new Map();

function makeFakeSocket() {
  socketHandlers = new Map();
  return {
    user: { id: "201000000000:12@s.whatsapp.net", name: "Operator" },
    ev: {
      on: (event, handler) => {
        const existing = socketHandlers.get(event) ?? [];
        socketHandlers.set(event, [...existing, handler]);
      },
      off: () => {},
      removeAllListeners: () => {},
    },
    sendMessage: jest.fn(async (jid, content, options) => {
      sent.push({ jid, content, options });
      return { key: { id: `WAMSG-${sent.length}`, remoteJid: jid } };
    }),
    relayMessage: jest.fn(async (jid, message, options) => {
      relayed.push({ jid, message, options });
      return { key: { id: "RELAYED" } };
    }),
    sendNode: jest.fn(async (node) => {
      nodes.push(node);
    }),
    generateMessageTag: () => "tag-1",
    waitForMessage: jest.fn(async () => ({})),
    refreshMediaConn: jest.fn(async () => ({
      auth: "media-token",
      hosts: [{ hostname: "mmg.whatsapp.net" }],
    })),
    end: jest.fn(),
    logout: jest.fn(async () => {}),
    onWhatsApp: jest.fn(async () => [{ exists: true, jid: "x" }]),
    profilePictureUrl: jest.fn(async () => null),
    groupFetchAllParticipating: jest.fn(async () => ({})),
    newsletterMetadata: jest.fn(async () => null),
    ws: { close: jest.fn() },
  };
}

let fakeSocket = makeFakeSocket();

/** Emit an event the way Baileys would. */
async function emit(event, payload) {
  for (const handler of socketHandlers.get(event) ?? []) {
    await handler(payload);
  }
}

// ── Boundaries ───────────────────────────────────────────────────────────────

const makeWASocket = jest.fn(() => fakeSocket);
const generateWAMessageFromContent = jest.fn(() => ({
  key: { id: "GENERATED" },
  message: { interactiveMessage: {} },
}));

jest.unstable_mockModule("baileys", () => ({
  default: makeWASocket,
  // `lib/interactiveMessage.js` builds its payload through the generated
  // protobuf types. `create` is a validating pass-through there, so echoing the
  // object back keeps the assertion about the *payload* rather than about
  // protobufjs.
  proto: {
    Message: {
      InteractiveMessage: { create: (value) => value },
    },
  },
  BufferJSON: { replacer: undefined, reviver: undefined },
  initAuthCreds: jest.fn(() => ({})),
  DisconnectReason: { loggedOut: 401, restartRequired: 515 },
  delay: jest.fn(async () => {}),
  encodeNewsletterMessage: jest.fn(() => Buffer.from("encoded")),
  generateMessageIDV2: jest.fn(() => "MSGID"),
  generateWAMessage: jest.fn(async () => ({
    key: { id: "GENERATED" },
    message: {},
  })),
  generateWAMessageFromContent,
  getUrlFromDirectPath: (p) => `https://mmg.whatsapp.net${p}`,
  isJidGroup: (jid) => String(jid).endsWith("@g.us"),
  isJidNewsletter: (jid) => String(jid).endsWith("@newsletter"),
  jidNormalizedUser: (jid) => String(jid).split(":")[0].replace(/:.*@/, "@"),
  makeCacheableSignalKeyStore: (keys) => keys,
  // The two the service must take from Baileys and not from this repository.
  generateThumbnail: jest.fn(async () => ({
    thumbnail: "BASE64THUMB",
    originalImageDimensions: { width: 640, height: 480 },
  })),
  getAudioDuration: jest.fn(async () => 12.4),
}));

jest.unstable_mockModule("baileys/lib/Socket/mex.js", () => ({
  executeWMexQuery: jest.fn(async () => []),
}));

// The version fetch is a request to web.whatsapp.com; no test makes one.
jest.unstable_mockModule("../src/services/whatsapp/waVersion.js", () => ({
  resolveWaVersion: jest.fn(async () => [2, 3000, 1]),
}));

jest.unstable_mockModule("../src/services/baileys_auth.js", () => ({
  useMongoDBAuthState: jest.fn(async () => ({
    state: { creds: { me: { id: "201000000000@s.whatsapp.net" } }, keys: {} },
    saveCreds: jest.fn(),
  })),
  clearAuthState: jest.fn(async () => {}),
}));

jest.unstable_mockModule("../src/services/connectionProxy.js", () => ({
  resolveWaProxy: jest.fn(async () => ({ url: null })),
  createProxyAgent: jest.fn(() => null),
}));

const contactJids = ["1@s.whatsapp.net", "2@s.whatsapp.net"];
jest.unstable_mockModule("../src/services/contactsStore.js", () => ({
  bindStoreToSocket: jest.fn(),
  clearContactsCache: jest.fn(),
  getContactJidsFromCache: jest.fn(() => contactJids),
}));

jest.unstable_mockModule("../src/services/notifications.js", () => ({
  notify: jest.fn(async () => null),
}));
jest.unstable_mockModule("../src/services/telegram.js", () => ({
  notifyConnectionRestored: jest.fn(async () => {}),
  sendTelegramNotification: jest.fn(async () => {}),
}));
jest.unstable_mockModule("../src/services/webhooks.js", () => ({
  emitWebhookEvent: jest.fn(async () => 0),
}));
jest.unstable_mockModule("../src/services/waDirectory.js", () => ({
  DIRECTORY_LIMIT: 1000,
  getContacts: jest.fn(async () => []),
  getGroups: jest.fn(async () => []),
  getChannels: jest.fn(async () => []),
  getChannelAvatar: jest.fn(async () => null),
  getDirectoryCounts: jest.fn(async () => ({
    contacts: 0,
    groups: 0,
    channels: 0,
  })),
}));

const modelStub = () => ({
  find: jest.fn(() => ({
    sort: () => ({ limit: () => ({ lean: async () => [] }) }),
    lean: async () => [],
  })),
  findOne: jest.fn(() => ({ lean: async () => null })),
  findOneAndUpdate: jest.fn(async () => null),
  updateOne: jest.fn(async () => ({ modifiedCount: 0 })),
  updateMany: jest.fn(async () => ({ modifiedCount: 0 })),
  deleteMany: jest.fn(async () => ({ deletedCount: 0 })),
  bulkWrite: jest.fn(async () => ({})),
  countDocuments: jest.fn(async () => 0),
  aggregate: jest.fn(async () => []),
  create: jest.fn(async (doc) => doc),
});

jest.unstable_mockModule("../src/models/WaChannel.js", () => ({
  WaChannel: modelStub(),
}));
jest.unstable_mockModule("../src/models/WaContact.js", () => ({
  WaContact: modelStub(),
}));
jest.unstable_mockModule("../src/models/WaGroup.js", () => ({
  WaGroup: modelStub(),
}));
jest.unstable_mockModule("../src/models/WaSession.js", () => ({
  WaSession: modelStub(),
}));
jest.unstable_mockModule("../src/models/AuditLog.js", () => ({
  AuditLog: modelStub(),
  writeAudit: jest.fn(async () => {}),
}));

// Media helpers that shell out to ffmpeg. These are this repository's own, and
// the point of naming them apart from the Baileys mock above is that
// `getAudioDuration` exists in both with different signatures: this one takes a
// path, Baileys' takes a buffer or a path.
const convertToOpus = jest.fn(async (input) => `${input}.opus`);
const localGetAudioDuration = jest.fn(async () => 30);
const trimAudioForStatus = jest.fn(async (input) => `${input}.trimmed.ogg`);
jest.unstable_mockModule("../src/lib/audioConverter.js", () => ({
  convertToOpus,
  getAudioDuration: localGetAudioDuration,
  isFFmpegAvailable: jest.fn(async () => true),
  trimAudioForStatus,
}));
const trimVideoForStatus = jest.fn(async (p) => `${p}.trimmed.mp4`);
jest.unstable_mockModule("../src/lib/videoProcessor.js", () => ({
  getVideoDuration: jest.fn(async () => 20),
  trimVideoForStatus,
  default: { trimVideoForStatus },
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }),
}));

const wa = await import("../src/services/whatsapp.js");
const { connectionState } = await import("../src/services/sessionState.js");

// ── Bringing the connection up ───────────────────────────────────────────────

/**
 * Start a connection and drive it to `open`, the way Baileys would.
 *
 * The senders all begin with `isConnected()`, so a test that skipped this
 * would only ever assert the disconnected branch.
 */
async function connect() {
  sent.length = 0;
  relayed.length = 0;
  nodes.length = 0;
  fakeSocket = makeFakeSocket();
  await wa.startConnection(true);
  await emit("connection.update", { connection: "open" });
}

beforeEach(async () => {
  jest.clearAllMocks();
  await connect();
});

afterEach(async () => {
  // Leaves no timer or generation behind for the next test.
  await wa.deleteSession().catch(() => {});
});

/** The most recent `sendMessage` call. */
const lastSend = () => sent.at(-1);

// ── Text ─────────────────────────────────────────────────────────────────────

describe("sendTextMessage", () => {
  test("sends the text to the JID it was given", async () => {
    const result = await wa.sendTextMessage("2010@s.whatsapp.net", "hello");

    expect(lastSend()).toMatchObject({
      jid: "2010@s.whatsapp.net",
      content: { text: "hello" },
      options: {},
    });
    // The full WAMessage is returned, because the caller stores `key` to be
    // able to edit or recall the message later.
    expect(result.key.id).toBeTruthy();
  });

  test("a status update carries the viewer list and the broadcast flag", async () => {
    // Without `statusJidList` a status is posted to nobody, silently.
    await wa.sendTextMessage("status@broadcast", "hi everyone");

    expect(lastSend().options).toMatchObject({
      statusJidList: contactJids,
      broadcast: true,
    });
  });

  test("refuses while disconnected rather than queueing into a dead socket", async () => {
    await wa.deleteSession();
    await expect(
      wa.sendTextMessage("2010@s.whatsapp.net", "x"),
    ).rejects.toThrow(/not connected/i);
  });
});

// ── Media ────────────────────────────────────────────────────────────────────

describe("sendImageMessage", () => {
  test("streams from a path and declares the mime type from the extension", async () => {
    // `{ url: path }` rather than a Buffer is deliberate: Baileys streams the
    // upload, and a large image read into memory first is how a worker dies.
    await wa.sendImageMessage(
      "2010@s.whatsapp.net",
      "/uploads/photo.png",
      "hi",
    );

    expect(lastSend().content).toMatchObject({
      image: { url: "/uploads/photo.png" },
      caption: "hi",
      mimetype: "image/png",
    });
  });

  test("falls back to JPEG for an extension it does not know", async () => {
    await wa.sendImageMessage("2010@s.whatsapp.net", "/uploads/photo.weird");
    expect(lastSend().content.mimetype).toBe("image/jpeg");
  });

  test("an image status carries the status styling as well as the viewers", async () => {
    await wa.sendImageMessage("status@broadcast", "/uploads/photo.jpg", "hi");

    expect(lastSend().options).toMatchObject({
      statusJidList: contactJids,
      broadcast: true,
      backgroundColor: "#000000",
      font: 1,
    });
  });
});

describe("sendVideoMessage", () => {
  test("streams from a path with a caption and a mime type", async () => {
    await wa.sendVideoMessage(
      "2010@s.whatsapp.net",
      "/uploads/clip.mp4",
      "look",
    );

    expect(lastSend().content).toMatchObject({
      video: { url: "/uploads/clip.mp4" },
      caption: "look",
      mimetype: "video/mp4",
    });
  });

  test("a video status is trimmed to WhatsApp's 90-second cap first", async () => {
    // WhatsApp silently refuses a longer status; trimming is what makes it
    // arrive at all.
    const { trimVideoForStatus } = await import("../src/lib/videoProcessor.js");
    await wa.sendVideoMessage("status@broadcast", "/uploads/long.mp4");

    expect(trimVideoForStatus).toHaveBeenCalledWith("/uploads/long.mp4", 90);
    expect(lastSend().content.video.url).toBe("/uploads/long.mp4.trimmed.mp4");
  });
});

describe("sendAudioMessage", () => {
  test("a voice note is converted to Opus and marked ptt", async () => {
    // WhatsApp renders a waveform only for `ptt: true` with Opus; anything
    // else arrives as a file attachment.
    await wa.sendAudioMessage("2010@s.whatsapp.net", "/uploads/note.m4a", true);

    expect(convertToOpus).toHaveBeenCalledWith("/uploads/note.m4a");
    expect(lastSend().content).toMatchObject({
      ptt: true,
      mimetype: "audio/ogg; codecs=opus",
    });
  });

  test("an ordinary audio file is not marked ptt", async () => {
    await wa.sendAudioMessage(
      "2010@s.whatsapp.net",
      "/uploads/song.mp3",
      false,
    );
    expect(lastSend().content.ptt).toBe(false);
  });

  test("the duration comes from this repository's converter, which takes a path", async () => {
    // The Baileys helper of the same name takes a buffer or a stream. Swapping
    // them produces no error and no duration — the clip arrives showing 0:00.
    await wa.sendAudioMessage("2010@s.whatsapp.net", "/uploads/note.m4a", true);

    expect(localGetAudioDuration).toHaveBeenCalledWith(
      expect.stringContaining("/uploads/note.m4a"),
    );
    expect(lastSend().content.seconds).toBe(30);
  });
});

describe("sendDocumentMessage", () => {
  // Note the parameter order: `(jid, documentPath, caption, filename)`. The
  // caption comes *before* the name, which reads backwards from every other
  // sender here and is exactly the kind of thing a refactor gets wrong.
  test("keeps the file name, because that is what the recipient sees", async () => {
    await wa.sendDocumentMessage(
      "2010@s.whatsapp.net",
      "/uploads/abc123.pdf",
      "here you go",
      "Quarterly report.pdf",
    );

    expect(lastSend().content).toMatchObject({
      document: { url: "/uploads/abc123.pdf" },
      fileName: "Quarterly report.pdf",
      caption: "here you go",
      mimetype: "application/pdf",
    });
  });

  test("falls back to the file on disk when no name was given", async () => {
    // The stored name is a random id; without this the recipient is offered
    // "abc123.pdf" to save, which is at least a real name and an honest one.
    await wa.sendDocumentMessage("2010@s.whatsapp.net", "/uploads/abc123.pdf");
    expect(lastSend().content.fileName).toBe("abc123.pdf");
  });

  test("an unknown extension is octet-stream rather than a guess", async () => {
    await wa.sendDocumentMessage("2010@s.whatsapp.net", "/uploads/thing.bin");
    expect(lastSend().content.mimetype).toBe("application/octet-stream");
  });
});

describe("sendMediaAlbum", () => {
  test("an empty parent is sent first, and every item anchors to its key", async () => {
    // Upstream Baileys does not take `{album: [...]}`. The parent carries only
    // the expected counts, and each child references it by key — a child that
    // lost `albumParentKey` arrives as a separate message in the chat.
    const result = await wa.sendMediaAlbum(
      "2010@s.whatsapp.net",
      ["/uploads/a.jpg", "/uploads/b.mp4"],
      "trip",
    );

    expect(sent).toHaveLength(3);
    expect(sent[0].content).toEqual({
      album: { expectedImageCount: 1, expectedVideoCount: 1 },
    });

    const parentKey = result.key;
    expect(parentKey?.id).toBeTruthy();
    expect(sent[1].content.image.url).toBe("/uploads/a.jpg");
    expect(sent[1].content.mimetype).toBe("image/jpeg");
    expect(sent[1].content.albumParentKey).toEqual(parentKey);
    expect(sent[2].content.video.url).toBe("/uploads/b.mp4");
    expect(sent[2].content.mimetype).toBe("video/mp4");
    expect(sent[2].content.albumParentKey).toEqual(parentKey);
    expect(result.albumChildren).toHaveLength(2);
  });

  test("the caption is on the first item only", async () => {
    // WhatsApp shows one caption per album; repeating it renders it under
    // every picture.
    await wa.sendMediaAlbum(
      "2010@s.whatsapp.net",
      ["/uploads/a.jpg", "/uploads/b.jpg"],
      "trip",
    );

    expect(sent[1].content.caption).toBe("trip");
    expect(sent[2].content.caption ?? "").toBe("");
  });

  test("one item is refused — an album of one is not an album", async () => {
    await expect(
      wa.sendMediaAlbum("2010@s.whatsapp.net", ["/uploads/a.jpg"]),
    ).rejects.toThrow(/at least 2/i);
    expect(sent).toHaveLength(0);
  });

  test("a document in an album is refused before anything is sent", async () => {
    await expect(
      wa.sendMediaAlbum("2010@s.whatsapp.net", [
        "/uploads/a.jpg",
        "/uploads/b.pdf",
      ]),
    ).rejects.toThrow(/images and videos/i);
    // Crucially, not after the parent went out: a stray empty album bubble in
    // the recipient's chat cannot be taken back.
    expect(sent).toHaveLength(0);
  });
});

// ── Interactive ──────────────────────────────────────────────────────────────

describe("sendPollMessage", () => {
  test("goes through the ordinary send path, so Baileys can decrypt votes", async () => {
    // Baileys generates the poll's message secret inside `sendMessage`;
    // relaying one by hand loses it and every vote is undecryptable.
    await wa.sendPollMessage("2010@s.whatsapp.net", {
      name: "Lunch?",
      options: ["Yes", "No"],
      selectableCount: 1,
    });

    expect(lastSend().jid).toBe("2010@s.whatsapp.net");
    expect(lastSend().content).toHaveProperty("poll");
    expect(relayed).toHaveLength(0);
  });
});

describe("sendInteractiveMessage", () => {
  const buttons = {
    body: "Pick one",
    buttons: [{ id: "a", text: "A", type: "reply" }],
  };

  test("is relayed by hand with the native-flow nodes attached", async () => {
    // `sendMessage` has no sugar for `interactiveMessage` and its sender never
    // attaches the binary nodes, so a plain send delivers the body text with
    // the buttons silently stripped. There is no error on that path, which is
    // why this asserts the relay rather than the outcome.
    await wa.sendInteractiveMessage("2010@s.whatsapp.net", "buttons", buttons);

    expect(relayed).toHaveLength(1);
    expect(sent).toHaveLength(0);
    expect(relayed[0].jid).toBe("2010@s.whatsapp.net");
    expect(relayed[0].options.additionalNodes).toBeTruthy();
    expect(relayed[0].options.messageId).toBe("GENERATED");
  });

  test("refuses a channel, where a native flow renders as an empty bubble", async () => {
    await expect(
      wa.sendInteractiveMessage("123@newsletter", "buttons", buttons),
    ).rejects.toThrow(/channel/i);
    expect(relayed).toHaveLength(0);
  });

  test("a button with no label is refused before the socket is touched", async () => {
    await expect(
      wa.sendInteractiveMessage("2010@s.whatsapp.net", "buttons", {
        body: "Pick one",
        buttons: [{ id: "a", type: "reply" }],
      }),
    ).rejects.toThrow(/label is required/i);
    expect(relayed).toHaveLength(0);
  });

  test("a javascript: URL button is refused — a button is a phishing surface", async () => {
    await expect(
      wa.sendInteractiveMessage("2010@s.whatsapp.net", "buttons", {
        body: "Pick one",
        buttons: [{ text: "Go", type: "url", url: "javascript:alert(1)" }],
      }),
    ).rejects.toThrow(/http or https/i);
    expect(relayed).toHaveLength(0);
  });
});

// ── The socket generation guard ──────────────────────────────────────────────

describe("session generation", () => {
  test("a send started before a reconnect does not land on the new socket", async () => {
    // Two sockets exist briefly during a reconnect. A message built for the
    // old one must not be delivered by the new one — it would be sent with
    // different credentials than the caller believed.
    const pending = wa.sendTextMessage("2010@s.whatsapp.net", "before");
    await wa.deleteSession();

    await expect(pending).rejects.toThrow(/not connected|connection changed/i);
  });

  test("a disconnected socket refuses every media type, not just text", async () => {
    await wa.deleteSession();

    await expect(
      wa.sendImageMessage("2010@s.whatsapp.net", "/a.jpg"),
    ).rejects.toThrow(/not connected/i);
    await expect(
      wa.sendVideoMessage("2010@s.whatsapp.net", "/a.mp4"),
    ).rejects.toThrow(/not connected/i);
    await expect(
      wa.sendAudioMessage("2010@s.whatsapp.net", "/a.mp3"),
    ).rejects.toThrow(/not connected/i);
    await expect(
      wa.sendDocumentMessage("2010@s.whatsapp.net", "/a.pdf"),
    ).rejects.toThrow(/not connected/i);
    await expect(wa.sendPollMessage("2010@s.whatsapp.net", {})).rejects.toThrow(
      /not connected/i,
    );
  });
});

// ── Errors ───────────────────────────────────────────────────────────────────

describe("error propagation", () => {
  test("a socket failure reaches the caller rather than resolving quietly", async () => {
    // The queue relies on this: a swallowed failure marks a message delivered
    // when it was not.
    fakeSocket.sendMessage.mockRejectedValueOnce(new Error("rate-overlimit"));

    await expect(
      wa.sendTextMessage("2010@s.whatsapp.net", "hello"),
    ).rejects.toThrow("rate-overlimit");
  });
});

// ── Connection state ─────────────────────────────────────────────────────────

describe("connection lifecycle", () => {
  test("opening reports connected and clears the QR", async () => {
    expect(connectionState.status).toBe("connected");
    expect(connectionState.qr).toBeNull();
  });

  test("a QR is published as a data URL the browser can render", async () => {
    await emit("connection.update", { qr: "2@abcdef" });
    expect(connectionState.status).toBe("qr");
    expect(connectionState.qr).toMatch(/^data:image\/png;base64,/);
  });

  test("isReadyForMessages tracks the socket, not the last thing that happened", async () => {
    expect(wa.isReadyForMessages()).toBe(true);
    await wa.deleteSession();
    expect(wa.isReadyForMessages()).toBe(false);
  });
});

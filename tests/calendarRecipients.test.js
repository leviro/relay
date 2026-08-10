import { jest } from "@jest/globals";

/**
 * The calendar names its events, or says what kind of chat they went to.
 *
 * It used to do neither: `displayName` fell back to `recipientPhone(job.jid)`,
 * which for a channel is an 18-digit newsletter id, and every scheduled send to
 * a channel showed up on the calendar as that number. The Telegram side was the
 * same shape with the chat id, and read the *message* type (`text`, `image`) as
 * if it were the chat type, so every Telegram event drew the group icon.
 */

const find = jest.fn();
const telegramFind = jest.fn();
const telegramChatFind = jest.fn();

jest.unstable_mockModule("../src/models/MessageQueue.js", () => ({
  MessageQueue: { find },
}));
jest.unstable_mockModule("../src/models/TelegramMessage.js", () => ({
  TelegramMessage: { find: telegramFind },
}));
jest.unstable_mockModule("../src/models/TelegramChat.js", () => ({
  TelegramChat: { find: telegramChatFind },
}));

const getRecipientNameMap = jest.fn();
jest.unstable_mockModule("../src/services/recipientDirectory.js", () => ({
  getRecipientNameMap,
  recipientPhone: (jid) => (jid ? String(jid).split("@")[0] : null),
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const { getCalendarEvents } = await import("../src/services/calendar.js");

/** The calendar chains `.sort().lean()` — it is bounded by a date range. */
function queryResult(records) {
  return { sort: jest.fn().mockReturnValue({ lean: () => records }) };
}

/** `TelegramChat.find` chains `.select().lean()`. */
function selectResult(records) {
  return { select: jest.fn().mockReturnValue({ lean: () => records }) };
}

const scheduleAt = new Date("2026-09-01T09:00:00.000Z");

function waJob(overrides) {
  return {
    _id: "mongo-1",
    jobId: "job-1",
    type: "text",
    text: "Hello",
    status: "scheduled",
    scheduleAt,
    createdAt: scheduleAt,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  getRecipientNameMap.mockResolvedValue(new Map());
  telegramFind.mockReturnValue(queryResult([]));
  telegramChatFind.mockReturnValue(selectResult([]));
});

describe("WhatsApp events", () => {
  test("an unnamed channel is labelled by kind, never by its id", async () => {
    find.mockReturnValue(
      queryResult([waJob({ jid: "120363417751622227@newsletter" })]),
    );

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.chatKind).toBe("channel");
    expect(event.extendedProps.recipient).toBeNull();
    expect(event.extendedProps.recipientPhone).toBeNull();
    // The client renders `chatKind` when there is no name; nothing in the
    // payload may carry the id into a visible field.
    expect(JSON.stringify(event.extendedProps)).not.toContain(
      "120363417751622227",
    );
  });

  test("a resolved channel name is what the event carries", async () => {
    find.mockReturnValue(
      queryResult([waJob({ jid: "120363417751622227@newsletter" })]),
    );
    getRecipientNameMap.mockResolvedValue(
      new Map([["120363417751622227@newsletter", "Announcements"]]),
    );

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.recipient).toBe("Announcements");
    expect(event.extendedProps.chatKind).toBe("channel");
  });

  test("a person keeps their number when no name is known", async () => {
    find.mockReturnValue(
      queryResult([waJob({ jid: "201005095412@s.whatsapp.net" })]),
    );

    const [event] = await getCalendarEvents({});

    // A phone number *is* how people read a contact — it is only group and
    // channel ids that mean nothing.
    expect(event.extendedProps.recipient).toBe("201005095412");
    expect(event.extendedProps.chatKind).toBe("person");
    expect(event.extendedProps.isGroup).toBe(false);
  });

  test("a LID chat is a person, not an unknown", async () => {
    find.mockReturnValue(queryResult([waJob({ jid: "12345678901234@lid" })]));

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.chatKind).toBe("person");
  });

  test("a group counts as a group for the icon", async () => {
    find.mockReturnValue(
      queryResult([waJob({ jid: "120363028712345678@g.us" })]),
    );
    getRecipientNameMap.mockResolvedValue(
      new Map([["120363028712345678@g.us", "Team"]]),
    );

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.recipient).toBe("Team");
    expect(event.extendedProps.isGroup).toBe(true);
  });
});

describe("Telegram events", () => {
  const telegramMessage = {
    _id: "mongo-tg",
    jobId: "tg-1",
    chatId: "-1001234567890",
    chatLabel: "Product updates",
    type: "image",
    status: "scheduled",
    scheduleAt,
    createdAt: scheduleAt,
  };

  test("the chat's kind comes from the chat, not from the message type", async () => {
    find.mockReturnValue(queryResult([]));
    telegramFind.mockReturnValue(queryResult([telegramMessage]));
    telegramChatFind.mockReturnValue(
      selectResult([{ chatId: "-1001234567890", type: "supergroup" }]),
    );

    const [event] = await getCalendarEvents({});

    // `type: "image"` is the message; a supergroup is a group for every
    // purpose this app has.
    expect(event.extendedProps.chatKind).toBe("group");
    expect(event.extendedProps.messageType).toBe("image");
    expect(event.extendedProps.recipient).toBe("Product updates");
  });

  test("a private chat is not drawn as a group", async () => {
    find.mockReturnValue(queryResult([]));
    telegramFind.mockReturnValue(queryResult([telegramMessage]));
    telegramChatFind.mockReturnValue(
      selectResult([{ chatId: "-1001234567890", type: "private" }]),
    );

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.chatKind).toBe("person");
    expect(event.extendedProps.isGroup).toBe(false);
  });

  test("an unlabelled chat does not fall back to its numeric id", async () => {
    find.mockReturnValue(queryResult([]));
    telegramFind.mockReturnValue(
      queryResult([{ ...telegramMessage, chatLabel: undefined }]),
    );

    const [event] = await getCalendarEvents({});

    expect(event.extendedProps.recipient).toBeNull();
    expect(event.extendedProps.chatKind).toBe("unknown");
  });
});

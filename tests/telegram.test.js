import { jest } from "@jest/globals";
import { Types } from "mongoose";
import {
  toChannelLinkDto,
  toTelegramAccountDto,
  toTelegramChatDto,
  toTelegramMessageDto,
} from "../src/dto/telegram.js";
import { tokenHintOf } from "../src/services/telegramApi.js";

describe("Telegram DTOs", () => {
  test("account DTO never exposes the bot token", () => {
    const dto = toTelegramAccountDto({
      botToken: "123456789:AAHsuperSecretTokenValue",
      tokenHint: "123456…alue",
      botId: 123456789,
      botUsername: "my_bot",
      botName: "My Bot",
      isActive: true,
    });

    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain("AAHsuperSecretTokenValue");
    expect(dto).not.toHaveProperty("botToken");
    expect(dto.tokenHint).toBe("123456…alue");
    expect(dto.botLink).toBe("https://t.me/my_bot");
    expect(dto.configured).toBe(true);
  });

  test("token hint keeps only the ends", () => {
    const hint = tokenHintOf("123456789:AAHsuperSecretTokenValue");
    expect(hint.startsWith("123456")).toBe(true);
    expect(hint).not.toContain("superSecret");
    // A too-short value reveals nothing at all.
    expect(tokenHintOf("abc")).toBe("••••");
  });

  test("chat DTO derives a label from whatever Telegram supplied", () => {
    expect(toTelegramChatDto({ chatId: "-100123", title: "News" }).label).toBe(
      "News",
    );
    expect(
      toTelegramChatDto({
        chatId: "42",
        firstName: "Ada",
        lastName: "Lovelace",
      }).label,
    ).toBe("Ada Lovelace");
    expect(toTelegramChatDto({ chatId: "7", username: "ada" }).label).toBe(
      "@ada",
    );
    // Last resort: the id itself, never an empty label.
    expect(toTelegramChatDto({ chatId: "99" }).label).toBe("99");
  });

  test("chat ids stay strings — they exceed Number.MAX_SAFE_INTEGER", () => {
    const dto = toTelegramChatDto({
      chatId: -1001234567890123,
      type: "channel",
    });
    expect(typeof dto.chatId).toBe("string");
  });

  test("link DTO derives which way a rule mirrors", () => {
    const oneWay = toChannelLinkDto({
      _id: new Types.ObjectId(),
      waJid: "1@s.whatsapp.net",
      telegramChatId: "-100",
      direction: "wa_to_tg",
    });
    expect(oneWay.mirrorsToTelegram).toBe(true);
    expect(oneWay.mirrorsToWhatsApp).toBe(false);

    const twoWay = toChannelLinkDto({
      _id: new Types.ObjectId(),
      waJid: "1@s.whatsapp.net",
      telegramChatId: "-100",
      direction: "both",
    });
    expect(twoWay.mirrorsToTelegram).toBe(true);
    expect(twoWay.mirrorsToWhatsApp).toBe(true);
    expect(twoWay.directionLabel).toBe("Two-way");
  });

  test("message DTO flags mirrored sends and normalizes dates", () => {
    const dto = toTelegramMessageDto({
      _id: new Types.ObjectId(),
      __v: 3,
      jobId: "job-1",
      chatId: "-100",
      type: "text",
      text: "**hi**",
      mediaPath: "/uploads/x.jpg",
      scheduleAt: new Date("2026-08-02T10:00:00.000Z"),
      mirroredFromJid: "1@s.whatsapp.net",
    });

    expect(dto).not.toHaveProperty("__v");
    // The server-side path is replaced by a boolean.
    expect(dto).not.toHaveProperty("mediaPath");
    expect(dto.hasMedia).toBe(true);
    expect(dto.isMirrored).toBe(true);
    expect(dto.scheduleAt).toBe("2026-08-02T10:00:00.000Z");
  });
});

describe("send identity routing", () => {
  const loadProcessor = async ({
    sendUserMessage,
    callApi,
    mirrorToWhatsApp,
  }) => {
    jest.resetModules();
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));
    jest.unstable_mockModule("../src/services/telegramApi.js", () => ({
      callApi,
      callApiWithFile: jest.fn(),
      getActiveToken: jest.fn().mockResolvedValue("token"),
      TelegramApiError: class extends Error {},
    }));
    jest.unstable_mockModule("../src/services/telegramUserClient.js", () => ({
      sendUserMessage,
    }));
    jest.unstable_mockModule("../src/services/telegramMessages.js", () => ({
      markTelegramJobActive: jest.fn(),
    }));
    jest.unstable_mockModule("../src/services/deliveryLease.js", () => ({
      DEFAULT_LEASE_MS: 60_000,
      claimTelegramJob: jest
        .fn()
        .mockResolvedValue({ action: "send", record: null }),
      renewTelegramClaim: jest.fn().mockResolvedValue(true),
      commitTelegramDelivery: jest.fn().mockResolvedValue({ committed: true }),
      releaseTelegramClaim: jest.fn().mockResolvedValue(true),
      markTelegramMirrored: jest.fn().mockResolvedValue(undefined),
      claimCampaignRecipient: jest
        .fn()
        .mockResolvedValue({ action: "send", record: null }),
      renewCampaignRecipientClaim: jest.fn().mockResolvedValue(true),
      releaseCampaignRecipientClaim: jest.fn().mockResolvedValue(true),
      startLeaseHeartbeat: jest.fn(() => ({ stop: jest.fn() })),
      isUnrecoverableError: (err) => err?.name === "UnrecoverableError",
      isDeliveryLeaseHeldError: (err) => err?.code === "delivery_lease_held",
    }));
    jest.unstable_mockModule("../src/services/campaign.js", () => ({
      updateRecipientStatus: jest.fn(),
    }));
    jest.unstable_mockModule("../src/services/messageMirror.js", () => ({
      mirrorToWhatsApp: mirrorToWhatsApp ?? jest.fn(),
      mirrorToTelegram: jest.fn(),
      MIRROR_SOURCE: "mirror",
    }));
    // The real module constructs a BullMQ Queue at import time, which opens a
    // Redis connection and never lets the test process exit.
    jest.unstable_mockModule("../src/queues/telegramQueue.js", () => ({
      JobNames: {
        SEND_TEXT: "tg-send-text",
        SEND_MEDIA: "tg-send-media",
        CAMPAIGN_BATCH: "campaign-batch",
      },
    }));
    return import("../src/workers/telegramProcessor.js");
  };

  const job = (identity) => ({
    name: "tg-send-text",
    id: "job-1",
    attemptsMade: 0,
    data: {
      mongoJobId: "job-1",
      chatId: "-100",
      identity,
      type: "text",
      text: "**hi**",
    },
  });

  test("every delivered message mirrors, whichever page composed it", async () => {
    // The bug this pins: mirroring used to live in the Telegram *controller*,
    // so a message sent from the Telegram page mirrored to WhatsApp and the
    // identical message sent from Compose did not — which reads as "linking
    // does not work at all". The WhatsApp direction has always mirrored from
    // its own processor; doing it here makes the two symmetric.
    const mirrorToWhatsApp = jest.fn().mockResolvedValue({ mirrored: 1 });
    const { processTelegramJob } = await loadProcessor({
      callApi: jest.fn().mockResolvedValue({ message_id: 7 }),
      sendUserMessage: jest.fn(),
      mirrorToWhatsApp,
    });

    await processTelegramJob(job("bot"));

    expect(mirrorToWhatsApp).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: "-100", type: "text", text: "**hi**" }),
    );
  });

  test("the personal account mirrors too", async () => {
    const mirrorToWhatsApp = jest.fn().mockResolvedValue({ mirrored: 0 });
    const { processTelegramJob } = await loadProcessor({
      callApi: jest.fn(),
      sendUserMessage: jest.fn().mockResolvedValue({ messageId: 4 }),
      mirrorToWhatsApp,
    });

    await processTelegramJob(job("personal"));

    expect(mirrorToWhatsApp).toHaveBeenCalledTimes(1);
  });

  test("a bot job goes out over the Bot API as escaped MarkdownV2", async () => {
    const callApi = jest.fn().mockResolvedValue({ message_id: 7 });
    const sendUserMessage = jest.fn();
    const { processTelegramJob } = await loadProcessor({
      callApi,
      sendUserMessage,
    });

    await processTelegramJob(job("bot"));

    expect(sendUserMessage).not.toHaveBeenCalled();
    expect(callApi).toHaveBeenCalledWith(
      "token",
      "sendMessage",
      expect.objectContaining({ text: "*hi*", parse_mode: "MarkdownV2" }),
    );
  });

  test("a personal job goes out over MTProto instead", async () => {
    const callApi = jest.fn();
    const sendUserMessage = jest.fn().mockResolvedValue({ messageId: 9 });
    const { processTelegramJob } = await loadProcessor({
      callApi,
      sendUserMessage,
    });

    // The two identities reach different chats; sending a personal-account
    // chat id through the bot is a guaranteed "chat not found".
    const result = await processTelegramJob(job("personal"));

    expect(callApi).not.toHaveBeenCalled();
    expect(sendUserMessage).toHaveBeenCalledWith({
      chatId: "-100",
      text: "**hi**",
      mediaPath: null,
      // MTProto infers nothing from the bytes: without the type, a video is
      // uploaded as a plain file and arrives with no thumbnail.
      mediaType: "text",
    });
    expect(result).toEqual({ messageId: 9, chatId: "-100" });
  });

  test("an unset identity still sends from the bot", async () => {
    const callApi = jest.fn().mockResolvedValue({ message_id: 1 });
    const sendUserMessage = jest.fn();
    const { processTelegramJob } = await loadProcessor({
      callApi,
      sendUserMessage,
    });

    await processTelegramJob(job(undefined));

    expect(callApi).toHaveBeenCalled();
    expect(sendUserMessage).not.toHaveBeenCalled();
  });
});

describe("mirroring safety", () => {
  const loadMirror = async (overrides = {}) => {
    jest.resetModules();
    // `unstable_mockModule` registrations outlive `resetModules`, and the
    // processor suite above mocks this very module — without dropping that
    // registration these tests would exercise the mock instead of the real
    // guards they exist to check.
    jest.unstable_unmockModule("../src/services/messageMirror.js");
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: { uploadsDir: "/tmp/leviro-relay-test-uploads" },
    }));
    jest.unstable_mockModule("../src/services/channelLinks.js", () => ({
      telegramTargetsFor: jest.fn().mockResolvedValue([]),
      whatsappTargetsFor: jest.fn().mockResolvedValue([]),
      recordMirror: jest.fn(),
      ...overrides,
    }));
    return import("../src/services/messageMirror.js");
  };

  test("a mirrored send is never mirrored again", async () => {
    const telegramTargetsFor = jest
      .fn()
      .mockResolvedValue([
        { id: "link-1", telegramChatId: "-100", telegramLabel: "News" },
      ]);
    const { mirrorToTelegram, MIRROR_SOURCE } = await loadMirror({
      telegramTargetsFor,
    });

    // Without this guard a two-way link would bounce the message forever.
    const result = await mirrorToTelegram({
      jid: "1@s.whatsapp.net",
      text: "hi",
      source: MIRROR_SOURCE,
    });

    expect(result).toEqual({ mirrored: 0 });
    expect(telegramTargetsFor).not.toHaveBeenCalled();
  });

  test("a mirroring failure never propagates to the original send", async () => {
    const telegramTargetsFor = jest
      .fn()
      .mockRejectedValue(new Error("mongo is down"));
    const { mirrorToTelegram } = await loadMirror({ telegramTargetsFor });

    await expect(
      mirrorToTelegram({ jid: "1@s.whatsapp.net", text: "hi" }),
    ).resolves.toEqual({ mirrored: 0 });
  });

  test("no links means no work", async () => {
    const { mirrorToWhatsApp } = await loadMirror();
    await expect(
      mirrorToWhatsApp({ chatId: "-100", text: "hi" }),
    ).resolves.toEqual({ mirrored: 0 });
  });
});

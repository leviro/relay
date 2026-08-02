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
    const dto = toTelegramChatDto({ chatId: -1001234567890123, type: "channel" });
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

describe("mirroring safety", () => {
  const loadMirror = async (overrides = {}) => {
    jest.resetModules();
    jest.unstable_mockModule("../src/lib/logger.js", () => ({
      createLogger: () => ({
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      }),
    }));
    jest.unstable_mockModule("../src/lib/config.js", () => ({
      config: { uploadsDir: "/tmp/wa-scheduler-test-uploads" },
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
    const telegramTargetsFor = jest.fn().mockResolvedValue([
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

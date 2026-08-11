import { Types } from "mongoose";
import { toApiKeyDto } from "../src/dto/apiKey.js";
import { toAuditDto } from "../src/dto/audit.js";
import { toCampaignDetailDto, toCampaignDto } from "../src/dto/campaign.js";
import { toWaChannelDto, toWaGroupDto } from "../src/dto/directory.js";
import { toJobDto } from "../src/dto/job.js";
import { toSettingsDto, toWaSessionDto } from "../src/dto/session.js";

describe("DTO layer", () => {
  test("job DTO drops __v and the raw WhatsApp message key", () => {
    const dto = toJobDto({
      _id: new Types.ObjectId(),
      __v: 7,
      jobId: "job-1",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      status: "completed",
      messageKey: '{"id":"ABCD","remoteJid":"x"}',
      scheduleAt: new Date("2026-08-02T10:00:00.000Z"),
      createdAt: new Date("2026-08-01T10:00:00.000Z"),
    });

    expect(dto).not.toHaveProperty("__v");
    expect(dto).not.toHaveProperty("_id");
    // Presence only — the key itself never leaves the server.
    expect(dto.message_key).toBe(true);
    expect(dto.hasMessageKey).toBe(true);
    expect(JSON.stringify(dto)).not.toContain("ABCD");
    // Dates are ISO strings, under both the camelCase and legacy spellings.
    expect(dto.scheduleAt).toBe("2026-08-02T10:00:00.000Z");
    expect(dto.schedule_at).toBe("2026-08-02T10:00:00.000Z");
  });

  test("job DTO renders missing dates as null, never Invalid Date", () => {
    const dto = toJobDto({ jobId: "job-2", scheduleAt: null, createdAt: "" });
    expect(dto.scheduleAt).toBeNull();
    expect(dto.created_at).toBeNull();
  });

  test("api key DTO never exposes the stored hash", () => {
    const dto = toApiKeyDto({
      _id: new Types.ObjectId(),
      __v: 0,
      keyHash: "deadbeefdeadbeef",
      keyPrefix: "wask_abc...xyz",
      name: "CI",
      isActive: true,
      expiresAt: new Date("2020-01-01T00:00:00.000Z"),
    });

    expect(JSON.stringify(dto)).not.toContain("deadbeef");
    expect(dto).not.toHaveProperty("keyHash");
    expect(dto.key_prefix).toBe("wask_abc...xyz");
    expect(dto.isExpired).toBe(true);
  });

  test("session DTO omits the raw Baileys payload", () => {
    const dto = toWaSessionDto({
      sessionId: "default",
      status: "connected",
      data: { creds: "secret-material" },
      updatedAt: new Date("2026-08-02T10:00:00.000Z"),
    });

    expect(dto).not.toHaveProperty("data");
    expect(JSON.stringify(dto)).not.toContain("secret-material");
    expect(dto.lastConnected).toBe("2026-08-02T10:00:00.000Z");
  });

  test("settings DTO reports the Telegram token as a boolean, not a value", () => {
    const dto = toSettingsDto({
      telegramBotToken: "123456:AAbbCC-secret",
      telegramChatId: "-100123",
      workingHours: { enabled: true, startHour: 8 },
    });

    expect(JSON.stringify(dto)).not.toContain("AAbbCC");
    expect(dto.telegramConfigured).toBe(true);
    expect(dto.workingHours.startHour).toBe(8);
    // Defaults fill in for fields the stored document omits.
    expect(dto.workingHours.endHour).toBe(21);
  });

  test("audit DTO redacts credential-shaped keys in the free-form details", () => {
    const dto = toAuditDto({
      action: "auth.login",
      details: {
        username: "admin",
        password: "hunter2",
        nested: { apiToken: "wask_live", safe: "keep" },
      },
      timestamp: new Date("2026-08-02T10:00:00.000Z"),
    });

    expect(dto.details.password).toBe("[redacted]");
    expect(dto.details.nested.apiToken).toBe("[redacted]");
    expect(dto.details.nested.safe).toBe("keep");
    expect(dto.details.username).toBe("admin");
  });

  test("channel DTO swaps the base64 avatar for a cacheable URL", () => {
    const dto = toWaChannelDto({
      jid: "123@newsletter",
      name: "News",
      imageId: "rev-9",
      image: "data:image/jpeg;base64,YWJj",
      subscriberCount: 12,
    });

    expect(JSON.stringify(dto)).not.toContain("base64");
    expect(dto.avatarUrl).toBe(
      "/api/media/channel/123%40newsletter/avatar?v=rev-9",
    );
    expect(dto.image).toBe(dto.avatarUrl);
    expect(dto.hasAvatar).toBe(true);
  });

  test("channel DTO reports no avatar rather than a URL that 404s", () => {
    const dto = toWaChannelDto({ jid: "456@newsletter", name: "Empty" });
    expect(dto.avatarUrl).toBeNull();
    expect(dto.hasAvatar).toBe(false);
  });

  test("channel DTO takes the list aggregation's hasImage over imageId", () => {
    // What the channel-list aggregation actually produces for a channel whose
    // metadata carried a picture revision but whose avatar download failed:
    // an imageId, and no image. Reading the revision as "there is an avatar"
    // pointed the client at a URL that 404s on every single load.
    const dto = toWaChannelDto({
      jid: "789@newsletter",
      name: "Revision without a picture",
      imageId: "rev-3",
      hasImage: false,
    });

    expect(dto.avatarUrl).toBeNull();
    expect(dto.hasAvatar).toBe(false);
  });

  test("channel DTO builds the URL from the aggregation's hasImage alone", () => {
    // The base64 payload is never projected into the list, so `hasImage` is
    // the only evidence the DTO gets there.
    const dto = toWaChannelDto({
      jid: "789@newsletter",
      name: "Pictured",
      imageId: "rev-4",
      hasImage: true,
    });

    expect(dto.avatarUrl).toBe(
      "/api/media/channel/789%40newsletter/avatar?v=rev-4",
    );
    expect(dto.hasAvatar).toBe(true);
  });

  test("group DTO converts WhatsApp epoch-seconds creation time to ISO", () => {
    const dto = toWaGroupDto({
      jid: "1@g.us",
      subject: "Team",
      creationTime: 1_767_225_000,
      canSend: undefined,
    });

    expect(dto.creationTime).toBe(new Date(1_767_225_000_000).toISOString());
    // Absent canSend means "sendable", matching the send-path filter.
    expect(dto.canSend).toBe(true);
    expect(dto.name).toBe("Team");
  });

  test("campaign list DTO omits recipients and derives progress", () => {
    const dto = toCampaignDto({
      _id: new Types.ObjectId(),
      name: "Launch",
      totalRecipients: 200,
      sentCount: 40,
      failedCount: 10,
      mediaPaths: ["/uploads/a.jpg"],
    });

    expect(dto).not.toHaveProperty("recipients");
    expect(dto.progressPercent).toBe(25);
    expect(dto.mediaCount).toBe(1);
  });

  test("campaign detail DTO renders the page it was handed", () => {
    // Recipients are their own collection now, so the page and the totals are
    // queried — the DTO no longer receives every recipient and slices. Its job
    // is to map, and to report where the page sits in the whole.
    const recipients = Array.from({ length: 3 }, (_, i) => ({
      index: 4 + i,
      jid: `${i}@s.whatsapp.net`,
      status: "pending",
    }));
    const dto = toCampaignDetailDto(
      { _id: new Types.ObjectId(), name: "Launch" },
      {
        recipients,
        recipientTotal: 10,
        offset: 4,
        counts: { pending: 10, editable: 0, revocable: 0 },
      },
    );

    expect(dto.recipients).toHaveLength(3);
    expect(dto.recipients[0].index).toBe(4);
    expect(dto.recipientOffset).toBe(4);
    expect(dto.recipientTotal).toBe(10);
    // Counted over the campaign, not the page: "10 still pending" has to be
    // true of the campaign even when three rows are on screen.
    expect(dto.revision.pending).toBe(10);
  });

  test("a personalized campaign says so without reading its recipients", () => {
    // Deriving this used to mean scanning every recipient for its own body.
    const dto = toCampaignDetailDto(
      { _id: new Types.ObjectId(), name: "Launch", personalized: true },
      { recipients: [], recipientTotal: 4000 },
    );
    expect(dto.revision.personalized).toBe(true);
  });
});

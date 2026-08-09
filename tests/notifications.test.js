import { jest } from "@jest/globals";

/**
 * Raising a notification.
 *
 * The rules worth pinning are the ones that protect the caller: `notify()` is
 * invoked from send paths, campaign completion and error handlers, so it must
 * never throw and never let its own failures (a dead Redis, a full disk)
 * become the caller's problem. The other is the per-type switch, which is the
 * difference between a useful bell and 5,000 popups from one campaign.
 */

const create = jest.fn(async (doc) => ({
  ...doc,
  _id: "n1",
  createdAt: new Date("2026-08-09T10:00:00Z"),
}));
const getSettings = jest.fn(async () => ({}));
const publish = jest.fn(async () => 1);
const pushToBrowsers = jest.fn(async () => ({ sent: 0, skipped: true }));

jest.unstable_mockModule("../src/models/Notification.js", () => ({
  Notification: {
    create,
    find: jest.fn(() => ({
      sort: () => ({
        skip: () => ({ limit: () => ({ lean: async () => [] }) }),
      }),
    })),
    deleteMany: jest.fn(async () => ({ deletedCount: 0 })),
    countDocuments: jest.fn(async () => 0),
    updateMany: jest.fn(async () => ({ modifiedCount: 0 })),
  },
}));
jest.unstable_mockModule("../src/models/Settings.js", () => ({
  Settings: {},
  getSettings,
  updateSettings: jest.fn(),
}));
jest.unstable_mockModule("../src/services/pushFcm.js", () => ({
  pushToBrowsers,
  isPushConfigured: jest.fn(async () => false),
  resetPushAuth: jest.fn(),
  FCM_SECRET_PURPOSE: "fcm-private-key",
}));

const { NOTIFICATION_TYPES, NOTIFICATION_DEFAULTS } = await import(
  "../src/events/notificationEvents.js"
);
const { CHANNELS } = await import("../src/events/channels.js");
const { notify, setNotificationPublisher } = await import(
  "../src/services/notifications.js"
);

setNotificationPublisher({ publish });

beforeEach(() => {
  create.mockClear();
  publish.mockClear();
  pushToBrowsers.mockClear();
  getSettings.mockReset();
  getSettings.mockResolvedValue({});
});

describe("raising a notification", () => {
  test("stores it and publishes it on the notification channel", async () => {
    const result = await notify({
      type: NOTIFICATION_TYPES.SESSION_CONNECTED,
      title: "WhatsApp connected",
      body: "Connected as +20100.",
      link: "/session",
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(
      CHANNELS.NOTIFICATION_NEW,
      expect.stringContaining("WhatsApp connected"),
    );
    expect(result).toMatchObject({
      id: "n1",
      type: "session.connected",
      severity: "success",
      readAt: null,
    });
  });

  test("an unknown type is refused rather than stored", async () => {
    const result = await notify({ type: "made.up", title: "Nope" });
    expect(result).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  test("message.sent is off by default, so a campaign cannot flood the bell", () => {
    // The switch itself is asserted below; this pins the intent behind it.
    expect(NOTIFICATION_DEFAULTS[NOTIFICATION_TYPES.MESSAGE_SENT]).toBe(false);
    expect(NOTIFICATION_DEFAULTS[NOTIFICATION_TYPES.MESSAGE_FAILED]).toBe(true);
  });

  test("a type switched off in settings is not stored at all", async () => {
    getSettings.mockResolvedValue({
      notifications: { types: new Map([["message.sent", false]]) },
    });
    const result = await notify({
      type: NOTIFICATION_TYPES.MESSAGE_SENT,
      title: "Message sent",
    });
    expect(result).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  test("a type switched on overrides its default", async () => {
    getSettings.mockResolvedValue({
      notifications: { types: new Map([["message.sent", true]]) },
    });
    await notify({
      type: NOTIFICATION_TYPES.MESSAGE_SENT,
      title: "Message sent",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  test("a type absent from settings falls back to its default", async () => {
    getSettings.mockResolvedValue({ notifications: { types: new Map() } });
    await notify({
      type: NOTIFICATION_TYPES.MESSAGE_SENT,
      title: "off by default",
    });
    expect(create).not.toHaveBeenCalled();

    await notify({
      type: NOTIFICATION_TYPES.MESSAGE_FAILED,
      title: "on by default",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("never becoming the caller's problem", () => {
  test("a failed write is swallowed, not thrown", async () => {
    create.mockRejectedValueOnce(new Error("mongo is down"));
    await expect(
      notify({ type: NOTIFICATION_TYPES.SYSTEM_ERROR, title: "boom" }),
    ).resolves.toBeNull();
  });

  test("a failed publish still returns the stored notification", async () => {
    // The row exists and the bell will show it on next load; only the live
    // push-out was lost.
    publish.mockImplementationOnce(() => {
      throw new Error("redis is down");
    });
    await expect(
      notify({ type: NOTIFICATION_TYPES.SYSTEM_ERROR, title: "boom" }),
    ).resolves.toMatchObject({ id: "n1" });
  });

  test("a settings read failing does not silence the notification", async () => {
    // The outage that broke the settings read is exactly what needs reporting.
    getSettings.mockRejectedValueOnce(new Error("mongo is down"));
    await notify({
      type: NOTIFICATION_TYPES.SYSTEM_ERROR,
      title: "still reported",
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

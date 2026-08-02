import { jest } from "@jest/globals";

const addBulk = jest.fn();

jest.unstable_mockModule("bullmq", () => ({
  Queue: class {
    constructor() {
      this.opts = { defaultJobOptions: { attempts: 5 } };
    }

    on() {}
    addBulk(jobs) {
      return addBulk(jobs);
    }
  },
}));

jest.unstable_mockModule("../src/config/redis.js", () => ({
  redisConnection: {},
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    error: jest.fn(),
  }),
}));

const { addCampaignBatch } = await import("../src/queues/messageQueue.js");

describe("campaign queue payloads", () => {
  test("rejects a batch whose schedule does not match its recipients", async () => {
    await expect(
      addCampaignBatch(
        "campaign-id",
        [{ jid: "one@s.whatsapp.net", index: 0 }],
        { messageType: "text", text: "Hello" },
        [],
      ),
    ).rejects.toThrow("equal lengths");
    expect(addBulk).not.toHaveBeenCalled();
  });

  test("uses each recipient's personalized message", async () => {
    addBulk.mockResolvedValue([{ id: "one" }, { id: "two" }]);

    await addCampaignBatch(
      "campaign-id",
      [
        {
          jid: "one@s.whatsapp.net",
          name: "One",
          index: 0,
          messageData: { text: "Hello One" },
        },
        {
          jid: "two@s.whatsapp.net",
          name: "Two",
          index: 1,
          messageData: { text: "Hello Two" },
        },
      ],
      { messageType: "text", text: "Hello {{name}}" },
      [0, 1000],
    );

    expect(addBulk).toHaveBeenCalledWith([
      expect.objectContaining({
        data: expect.objectContaining({ text: "Hello One" }),
      }),
      expect.objectContaining({
        data: expect.objectContaining({ text: "Hello Two" }),
      }),
    ]);
  });
});

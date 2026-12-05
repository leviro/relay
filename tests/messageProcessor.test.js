import { jest } from "@jest/globals";

const updateRecipientStatus = jest.fn();
const markBullJobActive = jest.fn().mockResolvedValue(undefined);
const sendTextMessage = jest.fn();

jest.unstable_mockModule("../src/services/campaign.js", () => ({
  updateRecipientStatus,
}));

jest.unstable_mockModule("../src/services/queue.js", () => ({
  markBullJobActive,
}));

jest.unstable_mockModule("../src/services/deliveryLease.js", () => ({
  DEFAULT_LEASE_MS: 60_000,
  claimMessageJob: jest
    .fn()
    .mockResolvedValue({ action: "send", record: null }),
  renewMessageClaim: jest.fn().mockResolvedValue(true),
  commitMessageDelivery: jest.fn().mockResolvedValue({ committed: true }),
  releaseMessageClaim: jest.fn().mockResolvedValue(true),
  markMessageMirrored: jest.fn().mockResolvedValue(undefined),
  claimCampaignRecipient: jest
    .fn()
    .mockResolvedValue({ action: "send", record: null }),
  renewCampaignRecipientClaim: jest.fn().mockResolvedValue(true),
  releaseCampaignRecipientClaim: jest.fn().mockResolvedValue(true),
  startLeaseHeartbeat: jest.fn(() => ({ stop: jest.fn() })),
  isUnrecoverableError: (err) => err?.name === "UnrecoverableError",
  isDeliveryLeaseHeldError: (err) => err?.code === "delivery_lease_held",
}));

jest.unstable_mockModule("../src/services/whatsapp.js", () => ({
  isConnected: () => true,
  sendTextMessage,
  sendImageMessage: jest.fn(),
  sendVideoMessage: jest.fn(),
  sendAudioMessage: jest.fn(),
  sendDocumentMessage: jest.fn(),
  sendMediaAlbum: jest.fn(),
  sendMediaFromUrl: jest.fn(),
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const { processMessageJob } = await import(
  "../src/workers/messageProcessor.js"
);

function campaignJob({ attemptsMade, attempts = 3 }) {
  return {
    id: "campaign-campaign-id-0",
    name: "campaign-batch",
    attemptsMade,
    opts: { attempts },
    data: {
      campaignId: "campaign-id",
      recipientIndex: 0,
      jid: "201000000000@s.whatsapp.net",
      messageType: "text",
      text: "hello",
    },
  };
}

describe("campaign message retries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sendTextMessage.mockRejectedValue(new Error("send failed"));
  });

  test("does not count a retryable delivery failure as terminal", async () => {
    const publisher = { publish: jest.fn().mockResolvedValue(1) };

    await expect(
      processMessageJob(campaignJob({ attemptsMade: 0 }), null, publisher),
    ).rejects.toThrow("send failed");

    expect(updateRecipientStatus).not.toHaveBeenCalled();
  });

  test("marks the recipient failed on the final attempt", async () => {
    const publisher = { publish: jest.fn().mockResolvedValue(1) };
    updateRecipientStatus.mockResolvedValue({
      sentCount: 0,
      failedCount: 1,
      totalRecipients: 1,
    });

    await expect(
      processMessageJob(campaignJob({ attemptsMade: 2 }), null, publisher),
    ).rejects.toThrow("send failed");

    expect(updateRecipientStatus).toHaveBeenCalledWith(
      "campaign-id",
      0,
      "failed",
      expect.objectContaining({ error: "send failed" }),
    );
  });
});

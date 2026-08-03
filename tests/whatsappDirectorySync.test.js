import { jest } from "@jest/globals";

const rawChannels = ["one", "two", "three"].map((id) => ({
  id: `${id}@newsletter`,
  thread_metadata: {
    name: { text: id },
    description: { text: `${id} description` },
    subscribers_count: "10",
    preview: { id: `picture-${id}` },
  },
  viewer_metadata: { role: "ADMIN", mute: "OFF" },
}));

// The sync reads cached channels through an aggregation that reports only
// whether an avatar exists, so the base64 payload never leaves MongoDB.
const cachedChannels = rawChannels.map((channel) => ({
  jid: channel.id,
  name: channel.thread_metadata.name.text,
  hasImage: true,
  imageId: channel.thread_metadata.preview.id,
}));

const findOneAndUpdate = jest.fn(async ({ jid }, update) => ({
  jid,
  ...(update.$set ?? update),
}));
const deleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });
const deleteContacts = jest.fn().mockResolvedValue({ deletedCount: 4 });
const deleteGroups = jest.fn().mockResolvedValue({ deletedCount: 2 });
const clearContactsCache = jest.fn();
const clearAuthState = jest.fn().mockResolvedValue(undefined);

jest.unstable_mockModule("baileys/lib/Socket/mex.js", () => ({
  executeWMexQuery: jest.fn().mockResolvedValue(rawChannels),
}));
const aggregate = jest.fn(async () => cachedChannels);
jest.unstable_mockModule("../src/models/WaChannel.js", () => ({
  WaChannel: {
    aggregate,
    findOneAndUpdate,
    deleteMany,
  },
}));
jest.unstable_mockModule("../src/models/WaContact.js", () => ({
  WaContact: { deleteMany: deleteContacts },
}));
jest.unstable_mockModule("../src/models/WaGroup.js", () => ({
  WaGroup: { deleteMany: deleteGroups },
}));
jest.unstable_mockModule("../src/models/WaSession.js", () => ({
  WaSession: {
    deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
    findOneAndUpdate: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.unstable_mockModule("../src/services/baileys_auth.js", () => ({
  clearAuthState,
  useMongoDBAuthState: jest.fn(),
}));
jest.unstable_mockModule("../src/services/contactsStore.js", () => ({
  bindStoreToSocket: jest.fn(),
  clearContactsCache,
  getContactJidsFromCache: () => [],
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const { deleteSession, fetchChannelsFromWA } = await import(
  "../src/services/whatsapp.js"
);

describe("WhatsApp channel thumbnail safety", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("fetches channel metadata strictly one by one and reuses cached icons", async () => {
    let activeRequests = 0;
    let maximumConcurrency = 0;
    const newsletterMetadata = jest.fn(async (_type, jid) => {
      activeRequests++;
      maximumConcurrency = Math.max(maximumConcurrency, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeRequests--;
      const id = jid.split("@")[0];
      return {
        id: jid,
        name: { id: `${id}-name`, text: id, update_time: "1" },
        description: {
          id: `${id}-description`,
          text: `${id} description`,
          update_time: "1",
        },
        subscribers: 10,
        picture: { id: `picture-${id}` },
      };
    });
    const profilePictureUrl = jest.fn();
    const socket = {
      query: jest.fn(),
      generateMessageTag: jest.fn(),
      newsletterMetadata,
      profilePictureUrl,
    };

    const syncing = fetchChannelsFromWA(socket);
    await jest.advanceTimersByTimeAsync(10_000);
    const result = await syncing;

    expect(result).toHaveLength(3);
    expect(newsletterMetadata).toHaveBeenCalledTimes(3);
    expect(maximumConcurrency).toBe(1);
    expect(profilePictureUrl).not.toHaveBeenCalled();
    expect(findOneAndUpdate).toHaveBeenCalledTimes(3);
    expect(findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      { jid: "one@newsletter" },
      {
        $set: expect.objectContaining({
          name: "one",
          description: "one description",
        }),
      },
      expect.objectContaining({ returnDocument: "after" }),
    );
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  test("purges only the WhatsApp-synchronized directory on logout", async () => {
    deleteMany.mockClear();
    await deleteSession();

    expect(clearAuthState).toHaveBeenCalledTimes(1);
    expect(deleteContacts).toHaveBeenCalledWith({});
    expect(deleteGroups).toHaveBeenCalledWith({});
    expect(deleteMany).toHaveBeenCalledWith({});
    expect(clearContactsCache).toHaveBeenCalledTimes(1);
  });
});

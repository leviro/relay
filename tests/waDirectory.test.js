import { jest } from "@jest/globals";

const findOne = jest.fn();
const aggregate = jest.fn();

jest.unstable_mockModule("../src/models/WaChannel.js", () => ({
  WaChannel: { findOne: () => ({ lean: findOne }), aggregate },
}));
jest.unstable_mockModule("../src/models/WaContact.js", () => ({
  WaContact: {},
}));
jest.unstable_mockModule("../src/models/WaGroup.js", () => ({
  WaGroup: {},
}));

const { getChannels, getChannelAvatar } = await import(
  "../src/services/waDirectory.js"
);

describe("WhatsApp channel directory images", () => {
  beforeEach(() => {
    findOne.mockReset();
    aggregate.mockReset().mockResolvedValue([]);
  });

  test("returns a cached raster avatar as-is", async () => {
    const cachedImage = "data:image/jpeg;base64,YWJj";
    findOne.mockResolvedValue({
      image: cachedImage,
      imageId: "v1",
      imageUpdatedAt: new Date("2026-01-01"),
    });

    await expect(getChannelAvatar("cached@newsletter")).resolves.toEqual({
      image: cachedImage,
      imageId: "v1",
      updatedAt: new Date("2026-01-01"),
    });
  });

  test.each([
    ["a relative WhatsApp thumbnail path", "/m1/v/t24/thumbnail"],
    ["a remote WhatsApp CDN URL", "https://pps.whatsapp.net/m1/img"],
  ])("returns null when the stored image is %s", async (_label, image) => {
    findOne.mockResolvedValue({ image, imageId: "v1" });

    await expect(getChannelAvatar("stale@newsletter")).resolves.toBeNull();
  });

  test("returns null when the channel has no stored image", async () => {
    findOne.mockResolvedValue(null);

    await expect(getChannelAvatar("missing@newsletter")).resolves.toBeNull();
  });

  test("getChannels filters to sendable channels only when requested", async () => {
    await getChannels({ sendableOnly: true });

    const pipeline = aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({
      $match: { role: { $in: ["ADMIN", "OWNER"] } },
    });
  });

  test("getChannels fetches every channel by default", async () => {
    await getChannels();

    const pipeline = aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({ $match: {} });
  });
});

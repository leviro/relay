/**
 * The socket's WhatsApp Web version is read from web.whatsapp.com, because the
 * one bundled in Baileys is retired and WhatsApp closes the socket with 405.
 * The request has to use the socket's proxy agent: it goes to a WhatsApp host
 * right before the socket does.
 */
import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const requestThroughAgent = jest.fn();

jest.unstable_mockModule("../src/lib/agentRequest.js", () => ({
  requestThroughAgent,
}));
jest.unstable_mockModule("baileys", () => ({
  DEFAULT_CONNECTION_CONFIG: { version: [2, 3000, 1] },
}));

const { fetchWaWebVersion, resetWaVersionCache, resolveWaVersion } =
  await import("../src/services/whatsapp/waVersion.js");

const HOUR_MS = 60 * 60 * 1000;
const logger = { info: jest.fn(), warn: jest.fn() };

function swJs(revision) {
  return {
    statusCode: 200,
    headers: {},
    body: Buffer.from(
      `self.__swData=JSON.parse(/*BTDS*/"{\\"client_revision\\":${revision}}");`,
    ),
  };
}

beforeEach(() => {
  resetWaVersionCache();
  requestThroughAgent.mockReset();
  logger.info.mockReset();
  logger.warn.mockReset();
});

describe("fetchWaWebVersion", () => {
  test("reads client_revision from sw.js through the given agent", async () => {
    const agent = { proxy: true };
    requestThroughAgent.mockResolvedValue(swJs(1056653580));

    await expect(fetchWaWebVersion(agent)).resolves.toEqual([
      2, 3000, 1056653580,
    ]);
    const [url, options] = requestThroughAgent.mock.calls[0];
    expect(url).toBe("https://web.whatsapp.com/sw.js");
    expect(options.agent).toBe(agent);
    expect(options.timeoutMs).toBeGreaterThan(0);
  });

  test("rejects a non-200 answer and a body without a revision", async () => {
    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 403,
      headers: {},
      body: Buffer.alloc(0),
    });
    await expect(fetchWaWebVersion(null)).rejects.toThrow("HTTP 403");

    requestThroughAgent.mockResolvedValueOnce({
      statusCode: 200,
      headers: {},
      body: Buffer.from("nothing here"),
    });
    await expect(fetchWaWebVersion(null)).rejects.toThrow("client_revision");
  });
});

describe("resolveWaVersion", () => {
  test("reuses a fetched version for an hour, then fetches again", async () => {
    let clock = 0;
    const now = () => clock;
    const fetchVersion = jest
      .fn()
      .mockResolvedValueOnce([2, 3000, 100])
      .mockResolvedValueOnce([2, 3000, 200]);
    const options = { logger, fetchVersion, now };

    await expect(resolveWaVersion(options)).resolves.toEqual([2, 3000, 100]);
    clock = HOUR_MS - 1;
    await expect(resolveWaVersion(options)).resolves.toEqual([2, 3000, 100]);
    expect(fetchVersion).toHaveBeenCalledTimes(1);

    clock = HOUR_MS;
    await expect(resolveWaVersion(options)).resolves.toEqual([2, 3000, 200]);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
  });

  test("a failed fetch reuses the last fetched version", async () => {
    let clock = 0;
    const now = () => clock;
    const fetchVersion = jest
      .fn()
      .mockResolvedValueOnce([2, 3000, 100])
      .mockRejectedValueOnce(new Error("offline"));

    await resolveWaVersion({ logger, fetchVersion, now });
    clock = HOUR_MS;
    await expect(
      resolveWaVersion({ logger, fetchVersion, now }),
    ).resolves.toEqual([2, 3000, 100]);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("offline"),
    );
  });

  test("with nothing fetched, falls back to the Baileys default and retries next time", async () => {
    const fetchVersion = jest
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce([2, 3000, 100]);

    await expect(resolveWaVersion({ logger, fetchVersion })).resolves.toEqual([
      2, 3000, 1,
    ]);
    await expect(resolveWaVersion({ logger, fetchVersion })).resolves.toEqual([
      2, 3000, 100,
    ]);
  });

  test("passes the socket's agent to the fetch", async () => {
    const agent = { proxy: true };
    const fetchVersion = jest.fn().mockResolvedValue([2, 3000, 100]);

    await resolveWaVersion({ agent, logger, fetchVersion });
    expect(fetchVersion).toHaveBeenCalledWith(agent);
  });
});

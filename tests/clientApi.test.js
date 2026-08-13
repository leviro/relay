import { jest } from "@jest/globals";

const originalDocument = globalThis.document;
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

globalThis.document = { cookie: "" };
globalThis.window = {
  clearTimeout,
  dispatchEvent: jest.fn(),
  setTimeout,
};

const { api } = await import("../client/src/lib/api.js");

describe("client API request lifecycle", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    globalThis.document = originalDocument;
    globalThis.fetch = originalFetch;
    globalThis.window = originalWindow;
  });

  test("rejects a hung request after its timeout", async () => {
    globalThis.fetch = jest.fn((_url, options) => {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener(
          "abort",
          () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          { once: true },
        );
      });
    });

    await expect(api("/auth/me", { timeoutMs: 5 })).rejects.toThrow(
      "Request timed out",
    );
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/me",
      expect.not.objectContaining({ timeoutMs: expect.anything() }),
    );
  });

  test("adds the SPA header required by protected download routes", async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: true });

    await api("/logs/error.log/download");

    const [, options] = fetch.mock.calls[0];
    expect(options.headers.get("X-Requested-With")).toBe("leviro-relay-spa");
  });
});

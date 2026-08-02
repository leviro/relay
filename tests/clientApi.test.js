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
});

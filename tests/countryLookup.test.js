import { jest } from "@jest/globals";

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const values = new Map();

globalThis.window = {
  clearTimeout,
  setTimeout,
  sessionStorage: {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  },
};

const { detectCountryCode } = await import(
  "../client/src/lib/countryLookup.js"
);

describe("country detection", () => {
  afterAll(() => {
    globalThis.fetch = originalFetch;
    globalThis.window = originalWindow;
  });

  test("uses country.is and caches its ISO country response", async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ip: "203.0.113.1", country: "EG" }),
    });

    await expect(detectCountryCode()).resolves.toBe("eg");
    await expect(detectCountryCode()).resolves.toBe("eg");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.country.is/",
      expect.objectContaining({ referrerPolicy: "no-referrer" }),
    );
  });
});

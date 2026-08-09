import { jest } from "@jest/globals";

/**
 * The WhatsApp connection proxy: URL hygiene and resolution precedence.
 *
 * The two behaviours worth pinning are the ones a regression would make
 * dangerous rather than merely broken: a Settings override must always beat
 * the .env value (an operator who clicked "direct" believes the proxy is
 * off), and an unusable configuration must throw instead of quietly
 * connecting from the server's real IP — hiding that IP is the entire reason
 * a proxy is configured.
 */

const getSettings = jest.fn();

jest.unstable_mockModule("../src/models/Settings.js", () => ({
  Settings: {},
  getSettings,
  updateSettings: jest.fn(),
}));

const { maskProxyUrl, normalizeProxyUrl, proxyUrlError } = await import(
  "../src/lib/proxyUrl.js"
);
const { config } = await import("../src/lib/config.js");
const { createProxyAgent, encryptProxyUrl, resolveWaProxy, describeWaProxy } =
  await import("../src/services/connectionProxy.js");

describe("proxy URL hygiene", () => {
  test("normalize trims and turns empty input into null", () => {
    expect(normalizeProxyUrl("  socks5://h:1080  ")).toBe("socks5://h:1080");
    expect(normalizeProxyUrl("   ")).toBeNull();
    expect(normalizeProxyUrl(undefined)).toBeNull();
  });

  test("accepts the schemes the agents implement", () => {
    for (const url of [
      "http://proxy.example:3128",
      "https://proxy.example:3128",
      "socks5://proxy.example:1080",
      "socks5h://proxy.example:1080",
      "socks4://proxy.example:1080",
      "socks5://user:pass@proxy.example:1080",
    ]) {
      expect(proxyUrlError(url)).toBeNull();
    }
  });

  test("rejects garbage and foreign schemes", () => {
    expect(proxyUrlError("not a url")).toBe("invalid");
    expect(proxyUrlError("ftp://proxy.example:21")).toBe("scheme");
    expect(proxyUrlError("proxy.example:1080")).toBe("scheme");
  });

  test("masking hides the password and nothing else", () => {
    expect(maskProxyUrl("socks5://alice:s3cret@proxy.example:1080")).toBe(
      "socks5://alice:***@proxy.example:1080",
    );
    expect(maskProxyUrl("http://proxy.example:3128/")).toBe(
      "http://proxy.example:3128/",
    );
  });

  test("masking never echoes an unparseable value", () => {
    expect(maskProxyUrl("::not-a-url-with-p4ssword::")).toBeNull();
    expect(maskProxyUrl(null)).toBeNull();
  });
});

describe("resolution precedence", () => {
  afterEach(() => {
    getSettings.mockReset();
    config.whatsapp.proxyUrl = null;
  });

  test("default mode falls through to the .env value", async () => {
    config.whatsapp.proxyUrl = "socks5://env.example:1080";
    getSettings.mockResolvedValue({});
    await expect(resolveWaProxy()).resolves.toEqual({
      url: "socks5://env.example:1080",
      source: "env",
    });
  });

  test("direct mode beats a configured .env proxy", async () => {
    config.whatsapp.proxyUrl = "socks5://env.example:1080";
    getSettings.mockResolvedValue({ waProxy: { mode: "direct" } });
    await expect(resolveWaProxy()).resolves.toEqual({
      url: null,
      source: "settings",
    });
  });

  test("a custom URL beats the .env value", async () => {
    config.whatsapp.proxyUrl = "socks5://env.example:1080";
    getSettings.mockResolvedValue({
      waProxy: {
        mode: "custom",
        urlEncrypted: encryptProxyUrl("http://user:pw@custom.example:3128"),
      },
    });
    await expect(resolveWaProxy()).resolves.toEqual({
      url: "http://user:pw@custom.example:3128",
      source: "settings",
    });
  });

  test("custom mode with no stored URL throws rather than guessing direct", async () => {
    getSettings.mockResolvedValue({ waProxy: { mode: "custom" } });
    await expect(resolveWaProxy()).rejects.toThrow(/re-save it in Settings/);
  });

  test("an undecryptable stored URL throws with a readable instruction", async () => {
    getSettings.mockResolvedValue({
      waProxy: { mode: "custom", urlEncrypted: "aa:bb:cc" },
    });
    await expect(resolveWaProxy()).rejects.toThrow(/cannot be decrypted/);
  });
});

describe("agent construction", () => {
  test("picks the agent family by scheme", () => {
    expect(createProxyAgent("http://proxy.example:3128").constructor.name).toBe(
      "HttpsProxyAgent",
    );
    expect(
      createProxyAgent("socks5://proxy.example:1080").constructor.name,
    ).toBe("SocksProxyAgent");
  });

  test("refuses an invalid URL instead of connecting direct", () => {
    expect(() => createProxyAgent("ftp://proxy.example:21")).toThrow(
      /not usable/,
    );
  });
});

describe("the settings page view", () => {
  afterEach(() => {
    getSettings.mockReset();
    config.whatsapp.proxyUrl = null;
  });

  test("returns modes and masked URLs, never the password", async () => {
    config.whatsapp.proxyUrl = "socks5://envuser:envpw@env.example:1080";
    getSettings.mockResolvedValue({
      waProxy: {
        mode: "custom",
        urlEncrypted: encryptProxyUrl("socks5://bob:hunter2@my.example:1080"),
      },
    });
    const view = await describeWaProxy();
    expect(view).toEqual({
      mode: "custom",
      customUrlMasked: "socks5://bob:***@my.example:1080",
      envUrlMasked: "socks5://envuser:***@env.example:1080",
      envConfigured: true,
    });
    expect(JSON.stringify(view)).not.toContain("hunter2");
    expect(JSON.stringify(view)).not.toContain("envpw");
  });

  test("an undecryptable stored URL degrades to an empty field, not an error", async () => {
    getSettings.mockResolvedValue({
      waProxy: { mode: "custom", urlEncrypted: "aa:bb:cc" },
    });
    await expect(describeWaProxy()).resolves.toEqual({
      mode: "custom",
      customUrlMasked: null,
      envUrlMasked: null,
      envConfigured: false,
    });
  });
});

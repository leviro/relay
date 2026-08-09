import { jest } from "@jest/globals";

/**
 * The WhatsApp connection proxy: URL hygiene, first-run seeding, and safe
 * failure.
 *
 * The behaviours worth pinning are the ones a regression would make dangerous
 * rather than merely broken: the `.env` value is copied into the database
 * exactly once (a proxy the operator later removes must not come back), and an
 * unusable configuration must throw instead of quietly connecting from the
 * server's real IP — hiding that IP is the entire reason a proxy is set up.
 */

const getSettings = jest.fn();
const updateSettings = jest.fn(async (fields) => ({
  waProxy: {
    initialized: true,
    urlEncrypted: fields["waProxy.urlEncrypted"] ?? "",
  },
}));

jest.unstable_mockModule("../src/models/Settings.js", () => ({
  Settings: {},
  getSettings,
  updateSettings,
}));

const { maskProxyUrl, normalizeProxyUrl, proxyUrlError } = await import(
  "../src/lib/proxyUrl.js"
);
const { config } = await import("../src/lib/config.js");
const {
  createProxyAgent,
  encryptProxyUrl,
  resolveWaProxy,
  describeWaProxy,
  proxyTestVerdict,
} = await import("../src/services/connectionProxy.js");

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

describe("resolution and first-run seeding", () => {
  afterEach(() => {
    getSettings.mockReset();
    updateSettings.mockClear();
    config.whatsapp.proxyUrl = null;
  });

  test("first run copies the .env proxy into the database, once", async () => {
    config.whatsapp.proxyUrl = "socks5://env.example:1080";
    getSettings.mockResolvedValue({ waProxy: { initialized: false } });

    const resolved = await resolveWaProxy();

    // The seed marks itself done and stores the encrypted .env value.
    expect(updateSettings).toHaveBeenCalledTimes(1);
    const seeded = updateSettings.mock.calls[0][0];
    expect(seeded["waProxy.initialized"]).toBe(true);
    expect(seeded["waProxy.urlEncrypted"]).toBeTruthy();
    expect(resolved.url).toBe("socks5://env.example:1080");
  });

  test("first run with no .env proxy just marks it initialized", async () => {
    getSettings.mockResolvedValue({ waProxy: { initialized: false } });
    const resolved = await resolveWaProxy();
    expect(updateSettings).toHaveBeenCalledWith({
      "waProxy.initialized": true,
    });
    expect(resolved.url).toBeNull();
  });

  test("once initialized, the .env value is never read again", async () => {
    config.whatsapp.proxyUrl = "socks5://env.example:1080";
    // Already set up, and the operator has since cleared the proxy.
    getSettings.mockResolvedValue({
      waProxy: { initialized: true, urlEncrypted: "" },
    });
    const resolved = await resolveWaProxy();
    expect(updateSettings).not.toHaveBeenCalled();
    expect(resolved.url).toBeNull();
  });

  test("a stored URL is used", async () => {
    getSettings.mockResolvedValue({
      waProxy: {
        initialized: true,
        urlEncrypted: encryptProxyUrl("http://user:pw@custom.example:3128"),
      },
    });
    await expect(resolveWaProxy()).resolves.toEqual({
      url: "http://user:pw@custom.example:3128",
    });
    expect(updateSettings).not.toHaveBeenCalled();
  });

  test("an undecryptable stored URL throws with a readable instruction", async () => {
    getSettings.mockResolvedValue({
      waProxy: { initialized: true, urlEncrypted: "aa:bb:cc" },
    });
    await expect(resolveWaProxy()).rejects.toThrow(/set it again in Settings/);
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

describe("what the two IP readings mean", () => {
  test("different addresses is the working case", () => {
    expect(
      proxyTestVerdict(
        { ok: true, ip: "5.6.7.8" },
        { ok: true, ip: "1.2.3.4" },
      ),
    ).toBe("working");
  });

  test("an identical address is reported, not passed off as success", () => {
    // A proxy on the server's own address answers fine and changes nothing —
    // the operator configured it precisely to change the exit IP, so this
    // cannot read as "working".
    expect(
      proxyTestVerdict(
        { ok: true, ip: "1.2.3.4" },
        { ok: true, ip: "1.2.3.4" },
      ),
    ).toBe("same-ip");
  });

  test("a proxy that did not answer is a failure whatever the direct check did", () => {
    expect(
      proxyTestVerdict(
        { ok: false, error: "Timed out" },
        { ok: true, ip: "1.2.3.4" },
      ),
    ).toBe("failed");
    expect(
      proxyTestVerdict({ ok: false, error: "Timed out" }, { ok: false }),
    ).toBe("failed");
  });

  test("a working proxy still reports working when the direct check fails", () => {
    // Egress may be firewalled except through the proxy — that is a working
    // proxy, not an inconclusive test.
    expect(proxyTestVerdict({ ok: true, ip: "5.6.7.8" }, { ok: false })).toBe(
      "working",
    );
  });
});

describe("the settings page view", () => {
  afterEach(() => {
    getSettings.mockReset();
    updateSettings.mockClear();
    config.whatsapp.proxyUrl = null;
  });

  test("reports the masked URL, never the password", async () => {
    getSettings.mockResolvedValue({
      waProxy: {
        initialized: true,
        urlEncrypted: encryptProxyUrl("socks5://bob:hunter2@my.example:1080"),
      },
    });
    const view = await describeWaProxy();
    expect(view).toEqual({
      enabled: true,
      urlMasked: "socks5://bob:***@my.example:1080",
    });
    expect(JSON.stringify(view)).not.toContain("hunter2");
  });

  test("reports 'no proxy' when none is stored", async () => {
    getSettings.mockResolvedValue({
      waProxy: { initialized: true, urlEncrypted: "" },
    });
    await expect(describeWaProxy()).resolves.toEqual({
      enabled: false,
      urlMasked: null,
    });
  });

  test("an undecryptable stored URL degrades to 'no proxy', not an error", async () => {
    getSettings.mockResolvedValue({
      waProxy: { initialized: true, urlEncrypted: "aa:bb:cc" },
    });
    await expect(describeWaProxy()).resolves.toEqual({
      enabled: false,
      urlMasked: null,
    });
  });
});

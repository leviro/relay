import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { jest } from "@jest/globals";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const readJson = (file) => JSON.parse(read(file));

/**
 * The product is Leviro Relay, everywhere it names itself.
 *
 * A rebrand is the kind of change that passes every existing test and still
 * ships half-done: nothing in this repository asserted its own product name
 * before, so a missed manifest entry or a stale browser title would have gone
 * out green. These are the values a person would check by hand on the way to
 * calling the migration finished.
 *
 * The other half is what must **not** change. "WhatsApp" and "Telegram" are
 * platforms this application talks to, not names for the application, and a
 * find-and-replace that caught them would rename the WhatsApp session, the
 * Telegram bot and every subsystem logger along with the product.
 */

const LEGACY = /WA Scheduler|WhatsApp Scheduler|wa-scheduler|wa-schedular/i;

describe("package metadata", () => {
  const pkg = readJson("package.json");

  test("is the scoped Leviro package, and cannot be published by accident", () => {
    expect(pkg.name).toBe("@leviro/relay");
    // Scoped names default to public on `npm publish`; `private` is what makes
    // the command refuse outright.
    expect(pkg.private).toBe(true);
  });

  test("declares no licence rather than a licence it does not have", () => {
    // MIT is withdrawn and the commercial licence has not been supplied. Any
    // SPDX identifier here would be a claim about terms that do not exist.
    expect(pkg.license).toBe("UNLICENSED");
    expect(pkg.author).toBe("Leviro");
  });

  test("describes both platforms, not only WhatsApp", () => {
    expect(pkg.description).toMatch(/WhatsApp and Telegram/);
    expect(pkg.description).not.toMatch(LEGACY);
    expect(pkg.keywords).toEqual(expect.arrayContaining(["telegram", "relay"]));
  });
});

describe("what the browser and the installer show", () => {
  const html = read("client/index.html");
  const manifest = readJson("public/manifest.webmanifest");

  test("the tab says Leviro Relay", () => {
    expect(html).toContain("<title>Leviro Relay</title>");
    expect(html).toContain(
      '<meta name="application-name" content="Leviro Relay" />',
    );
  });

  test("the PWA installs as Leviro Relay, shortened to Relay", () => {
    expect(manifest.name).toBe("Leviro Relay");
    // The short name is what a home screen renders under the icon, where
    // "Leviro Relay" truncates.
    expect(manifest.short_name).toBe("Relay");
  });

  test("neither carries the old product name", () => {
    expect(html).not.toMatch(LEGACY);
    expect(JSON.stringify(manifest)).not.toMatch(LEGACY);
  });

  test("the share target survives the rename", () => {
    // The manifest entry is what puts the app in the OS share sheet at all;
    // a rebrand that dropped it would remove a feature silently.
    expect(manifest.share_target?.action).toBe("/share-target");
    expect(manifest.share_target?.method?.toUpperCase()).toBe("POST");
  });
});

describe("the service worker's caches", () => {
  const sw = read("public/sw.js");

  test("are named for the new product", () => {
    expect(sw).toContain('const CACHE_PREFIX = "leviro-relay"');
  });

  test("still sweep the caches the old name left behind", () => {
    // Renaming the prefix alone would strand every `wa-scheduler-*` cache on
    // disk for ever, because the `activate` filter is keyed on the prefix.
    expect(sw).toContain('const LEGACY_CACHE_PREFIX = "wa-scheduler"');
    expect(sw).toContain("LEGACY_CACHE_PREFIX}-");
  });

  test("are versioned past the shell the old build cached", () => {
    // An old shell sends the old `X-Requested-With` value; served beside the
    // new one it looks like a broken app rather than a stale asset.
    expect(sw).toMatch(/const CACHE_VERSION = "v([5-9]|\d\d)"/);
  });
});

describe("the internal API gate", () => {
  test("accepts the new header value", async () => {
    const { INTERNAL_HEADER_VALUE } = await import(
      "../src/middleware/internalOnly.js"
    );
    expect(INTERNAL_HEADER_VALUE).toBe("leviro-relay-spa");
  });

  test("still accepts the value a cached shell sends", async () => {
    // Deliberate, and load-bearing for exactly one release: the service worker
    // serves the previous bundle on the first load after this deploy.
    const { internalOnly } = await import("../src/middleware/internalOnly.js");
    for (const sent of ["leviro-relay-spa", "wa-scheduler-spa"]) {
      const next = jest.fn();
      internalOnly(
        { path: "/queue", get: () => sent },
        { status: () => ({ json: () => {} }) },
        next,
      );
      expect(next).toHaveBeenCalled();
    }
  });

  test("refuses anything else", async () => {
    const { internalOnly } = await import("../src/middleware/internalOnly.js");
    const json = jest.fn();
    const next = jest.fn();
    internalOnly(
      { path: "/queue", get: () => "XMLHttpRequest" },
      { status: () => ({ json }) },
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalled();
  });
});

describe("container and deployment identity", () => {
  const dockerfile = read("Dockerfile");
  const compose = read("compose.yaml");

  test("the image is titled Leviro Relay and vendored to Leviro", () => {
    expect(dockerfile).toContain(
      'org.opencontainers.image.title="Leviro Relay"',
    );
    expect(dockerfile).toContain('org.opencontainers.image.vendor="Leviro"');
  });

  test("the Compose project and database are leviro-relay", () => {
    expect(compose).toContain("name: leviro-relay");
    expect(compose).toContain("mongodb://mongodb:27017/leviro-relay");
  });
});

describe("what the rename must not touch", () => {
  test("platform names stay platform names", () => {
    const en = read("client/src/locales/en.js");
    // These describe WhatsApp and Telegram, not this product. A replacement
    // broad enough to catch the old name would have renamed them too.
    expect(en).toMatch(/WhatsApp/);
    expect(en).toMatch(/Telegram/);
  });

  test("subsystem loggers keep their own names", () => {
    expect(read("src/services/whatsapp.js")).toMatch(
      /createLogger\("whatsapp"\)/,
    );
    expect(read("src/services/baileys_auth.js")).toMatch(/baileys/i);
  });
});

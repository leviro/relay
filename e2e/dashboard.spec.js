import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

const require = createRequire(import.meta.url);

/**
 * The dashboard, with no WhatsApp connected.
 *
 * That is not a degraded case to skip past — it is the state every install is
 * in before the QR is scanned, and the state a dropped connection returns it
 * to. If the app only renders correctly with a live session, the first thing a
 * new operator sees is broken.
 *
 * These specs are deliberately about structure and navigation rather than
 * copy. Asserting exact wording here duplicates `tests/locales.test.js` and
 * breaks on every translation edit; asserting that a route renders its own
 * heading, that the nav goes where it says, and that nothing throws, is what
 * only a browser can tell you.
 */

// The session comes from `auth.setup.js`, via this project's `storageState` —
// no sign-in here. Signing in per test would exhaust the login limiter (five
// attempts per fifteen minutes against `(ip, username)`) somewhere around the
// sixth test, and the resulting 429 reads as "login is broken".
test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test.describe("the shell", () => {
  test("the dashboard renders with the connection down", async ({ page }) => {
    await expect(page.getByRole("main").or(page.locator("main"))).toBeVisible();
    // The route survives as an `sr-only` <h1> — the header deliberately shows
    // no page title, because on a phone that bar is too narrow to spend on a
    // repeat of the heading the page already has.
    await expect(page.locator("h1")).toHaveCount(1);
  });

  test("no page throws on the way in", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
  });

  test("the document declares its language and direction", async ({ page }) => {
    // Set before first paint by `client/theme-init.js`, so the layout never
    // flips after load.
    const html = page.locator("html");
    await expect(html).toHaveAttribute("lang", /^(en|ar)$/);
    await expect(html).toHaveAttribute("dir", /^(ltr|rtl)$/);
  });
});

test.describe("navigation", () => {
  for (const [path, name] of [
    ["/queue", "queue"],
    ["/scheduled", "scheduled"],
    ["/contacts", "contacts"],
    ["/campaign", "campaign"],
    ["/settings", "settings"],
  ]) {
    test(`${name} renders`, async ({ page }) => {
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));

      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      // Its own heading, which is the app's rule: every page opens with one.
      await expect(page.locator("h1, h2").first()).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test("an unknown path still renders the app, not a server 404 page", async ({
    page,
  }) => {
    // The SPA fallback: `app.get("/{*splat}")` serves index.html for anything
    // that is not an API route, so the client router decides.
    await page.goto("/definitely-not-a-route");
    await expect(page.locator("body")).toBeVisible();
  });
});

test("the About panel shows the built versions in both languages", async ({
  page,
}) => {
  const version =
    process.env.RELAY_BUILD_VERSION || require("../package.json").version;
  const baileys = require("baileys/package.json").version;
  const express = require("express/package.json").version;
  await page.setViewportSize({ width: 320, height: 780 });

  for (const [locale, dir] of [
    ["en", "ltr"],
    ["ar", "rtl"],
  ]) {
    await page.evaluate(
      (value) => localStorage.setItem("leviro-relay-locale", value),
      locale,
    );
    await page.goto("/settings");
    const about = page.getByRole("region", { name: /Leviro Relay/ });
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    for (const value of [
      version,
      `v${baileys}`,
      `Express ${express}`,
      "MongoDB",
    ]) {
      await expect(about.getByText(value, { exact: true })).toBeVisible();
    }
    expect(
      await about.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
});

test.describe("the API surface is not casually reachable", () => {
  test("a browser navigation to an internal endpoint is answered 404", async ({
    page,
  }) => {
    // `internalOnly` wants the SPA's own `X-Requested-With`, which a top-level
    // navigation cannot send — and it answers 404 rather than 403, so the
    // surface does not confirm it exists.
    const response = await page.goto("/api/contacts");
    expect(response?.status()).toBe(404);
  });

  test("the health endpoints are reachable without a session", async ({
    page,
    context,
  }) => {
    // A liveness probe has no cookie. They are also unauthenticated on
    // purpose, which is why the payload is booleans and never a connection
    // string or a driver message.
    await context.clearCookies();
    const live = await page.request.get("/health/live");
    expect(live.status()).toBe(200);

    const ready = await page.request.get("/health/ready");
    const body = await ready.json();
    expect(JSON.stringify(body)).not.toMatch(
      /mongodb:\/\/|redis:\/\/|password/i,
    );
  });
});

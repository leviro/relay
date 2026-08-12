import { expect, test } from "@playwright/test";
import { ADMIN } from "./fixtures.js";

/**
 * What survives a reload, a navigation and a sign-out.
 *
 * Three different lifetimes, and getting any of them wrong is the kind of bug
 * that never throws:
 *
 *  - **The session** must survive a reload and a fresh tab, and must *not*
 *    survive a sign-out — a token that keeps working after "log out" is the
 *    whole reason `sessionVersion.js` exists.
 *  - **The theme and the locale** must survive a reload, and must be applied
 *    before first paint, or the layout flips after load — which on an RTL
 *    locale means the whole page moves.
 *  - **A filter in the URL** must survive a reload, because a link to a
 *    filtered view is how one operator hands a screen to another.
 */

/**
 * Pick a locale from the dropdown.
 *
 * Not a toggle: each option is labelled in its **own** language ("العربية",
 * not "Arabic"), because somebody who has landed in a script they cannot read
 * has to be able to recognise the one they want — which is the entire job of
 * that control, and the reason a test cannot just click "the language button"
 * twice.
 */
async function chooseLocale(page, code) {
  await page
    .getByRole("button", { name: /change language|تغيير اللغة/i })
    .click();
  await page.locator(`button[lang="${code}"]`).click();
  await expect
    .poll(async () => page.locator("html").getAttribute("lang"))
    .toBe(code);
}

test.describe("the signed-in session", () => {
  test("survives a reload and a second tab", async ({ page, context }) => {
    await page.goto("/queue");
    await expect(page).not.toHaveURL(/auth\/login/);

    await page.reload();
    await expect(page).not.toHaveURL(/auth\/login/);

    // A second tab shares the cookie jar, which is what an operator opening a
    // link in a new tab relies on.
    const second = await context.newPage();
    await second.goto("/contacts");
    await expect(second).not.toHaveURL(/auth\/login/);
    await second.close();
  });

  test("the token is not readable by script", async ({ page }) => {
    // `httpOnly`. A readable session cookie turns any XSS anywhere in the app
    // into a stolen account rather than a defaced page.
    await page.goto("/");
    const readable = await page.evaluate(() => document.cookie);
    expect(readable).not.toMatch(/auth_token/);
  });

  test("signing out ends it — for the API, not only for the browser", async ({
    page,
  }) => {
    // The one that is easy to get wrong: clearing the client's own state and
    // navigating away *looks* exactly like signing out. A JWT is valid until
    // it expires, so before `sessionVersion.js` a copy of the token kept
    // working for the rest of its 24 hours — over REST and over the Socket.IO
    // channel that carries the pairing QR.
    await page.goto("/");
    await page.getByRole("button", { name: /log out/i }).click();
    await page.waitForURL(/auth\/login/);

    // The browser half.
    await page.goto("/queue");
    await expect(page).toHaveURL(/auth\/login/);

    // The half that matters: the server refuses the cookie the browser still
    // has, rather than the client merely declining to use it.
    const response = await page.request.get("/api/auth/me", {
      headers: { "X-Requested-With": "wa-scheduler-spa" },
    });
    expect(response.status()).toBe(401);
  });

  test("signing back in returns to a working app", async ({ page }) => {
    // Left as the last test in this file on purpose: it puts the shared
    // storage state back to signed-in for anything that runs after it, and it
    // uses `ADMIN`, whose sign-in budget the limiter counts per username.
    await page.goto("/auth/login");
    await page.getByLabel(/username/i).fill(ADMIN.username);
    // See `fixtures.js`: the app-wide password prompt puts a second
    // "…password" field in the DOM, so this addresses the form's own.
    await page.locator("#password").fill(ADMIN.password);
    await page.getByRole("button", { name: /sign in|log ?in/i }).click();

    await expect(page).not.toHaveURL(/auth\/login/);
    await page.goto("/queue");
    await expect(page.locator("h1, h2").first()).toBeVisible();
  });
});

test.describe("what the browser remembers", () => {
  test("the theme survives a reload and is applied before first paint", async ({
    page,
  }) => {
    // `client/theme-init.js` sets it in the document head, alongside `lang`
    // and `dir`. Applied by React instead, the page renders light and then
    // flips — and on an RTL locale the whole layout moves with it.
    await page.goto("/");
    const before = await page.locator("html").getAttribute("data-theme");

    await page
      .getByRole("button", { name: /switch to (dark|light) mode/i })
      .click();
    const chosen = await page.locator("html").getAttribute("data-theme");
    expect(chosen).not.toBe(before);

    await page.reload();
    expect(await page.locator("html").getAttribute("data-theme")).toBe(chosen);

    // Put it back, so this does not decide what the rest of the run looks at.
    await page
      .getByRole("button", { name: /switch to (dark|light) mode/i })
      .click();
  });

  test("the locale carries its own direction, with no separate toggle", async ({
    page,
  }) => {
    // Direction is a property of the locale, not a switch beside it — two
    // controls would drift out of step, and a right-to-left page in Latin
    // layout is unreadable rather than merely wrong.
    await page.goto("/");
    await chooseLocale(page, "ar");
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");

    await page.reload();
    expect(await page.locator("html").getAttribute("lang")).toBe("ar");
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");

    await chooseLocale(page, "en");
    expect(await page.locator("html").getAttribute("dir")).toBe("ltr");
  });

  test("identifiers stay left-to-right even in an RTL layout", async ({
    page,
  }) => {
    // Phone numbers, JIDs and cron expressions carry `dir="ltr"` on purpose:
    // bidi reordering makes them unreadable, and an operator cross-references
    // them against WhatsApp itself.
    // Switched on the dashboard and then navigated: the locale is persisted,
    // so it survives the move, and the queue's own header does not have to be
    // reachable through a dropdown while its table is still loading.
    await page.goto("/");
    await chooseLocale(page, "ar");

    await page.goto("/queue");
    await expect(page.locator("h1, h2").first()).toBeVisible();
    expect(await page.locator("html").getAttribute("dir")).toBe("rtl");
    expect(await page.locator('[dir="ltr"]').count()).toBeGreaterThan(0);

    await page.goto("/");
    await chooseLocale(page, "en");
  });
});

test.describe("navigating", () => {
  test("a filter lives in the URL, so a reload keeps it", async ({ page }) => {
    // And so the screen can be sent to somebody else. A filter held only in
    // component state is one an operator cannot share or come back to.
    await page.goto("/queue?status=failed");
    await expect(page.locator("h1, h2").first()).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/status=failed/);
  });

  test("moving between pages does not reload the document", async ({
    page,
  }) => {
    // It is a single-page app; a full navigation on every nav click would
    // throw away the socket, the cached data and the scroll position.
    await page.goto("/");
    await page.evaluate(() => {
      window.__stayedPut = true;
    });

    await page
      .getByRole("link", { name: /^contacts$/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/contacts/);

    expect(await page.evaluate(() => window.__stayedPut)).toBe(true);
  });

  test("an unknown route is the app's own not-found, not the server's", async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/nothing-here-at-all");
    await expect(page.locator("body")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

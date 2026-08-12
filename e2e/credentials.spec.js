import { expect, test } from "@playwright/test";
import { ADMIN, STORAGE_STATE, signIn } from "./fixtures.js";

/**
 * Two things only a real browser against the real server can answer.
 *
 * **An API key, used.** The integration suite proves `/api/v1` accepts a key
 * and refuses it after revocation, but it mints the key by calling the service.
 * What is untested below that is the whole chain an operator actually walks:
 * the page opens the password prompt, the prompt's confirmation becomes a
 * cookie, the cookie satisfies `requirePassword` on the *next* request, the key
 * comes back once, and that key — copied out of the DOM — is honoured by a
 * completely separate request context carrying no session at all.
 *
 * **A session revocation, felt by a window that is already open.**
 * `sessionVersion` orphans every token minted under the old generation. That is
 * three moving parts — the counter, `requireAuth`'s check, and the SPA noticing
 * a 401 and going to the login page — and each is correct on its own in a way
 * that still leaves an operator staring at a screen that quietly stops
 * working.
 */

/** Read the key out of the "save this now" dialog. */
async function createKey(page, name) {
  await page.goto("/api-access");
  await page
    .getByRole("button", { name: /new (api )?key|create/i })
    .first()
    .click();

  const form = page
    .getByRole("dialog")
    .filter({ hasText: /create/i })
    .first();
  await form.getByRole("textbox").first().fill(name);
  await form.getByRole("button", { name: /create|generate/i }).click();

  // The password prompt — the session is already authenticated, and this is
  // still asked, because a key outlives the session that made it.
  const prompt = page
    .getByRole("dialog")
    .filter({ hasText: /confirm your password/i });
  await expect(prompt).toBeVisible();
  await prompt
    .getByRole("textbox")
    .or(page.locator('input[type="password"]'))
    .first()
    .fill(ADMIN.password);
  await prompt.getByRole("button", { name: /^confirm$/i }).click();

  const shown = page
    .locator("code")
    .filter({ hasText: /^[A-Za-z0-9_.-]{24,}$/ })
    .first();
  await expect(shown).toBeVisible({ timeout: 15_000 });
  const key = (await shown.textContent())?.trim();
  expect(key).toBeTruthy();
  return key;
}

test.describe("an API key, from the page to the public surface", () => {
  test("is minted behind the password prompt, works, then stops on revoke", async ({
    page,
    playwright,
    baseURL,
  }) => {
    const key = await createKey(page, "e2e integration");

    // A request context with no cookies and no CSRF token — the shape a
    // third-party integration actually has.
    const anonymous = await playwright.request.newContext({ baseURL });
    try {
      const accepted = await anonymous.get("/api/v1/session", {
        headers: { "X-API-Key": key },
      });
      expect(accepted.status()).toBe(200);

      // Revoke it from the page the operator would use. The Done button has to
      // be addressed inside its own dialog: the backdrop is also a labelled
      // "close" button and matches first, and clicking it is intercepted by the
      // key it sits behind.
      const shownDialog = page
        .getByRole("dialog")
        .filter({ hasText: /api key created/i });
      await shownDialog.getByRole("button", { name: /^done$/i }).click();
      // The table row, not the card: the card list is `md:hidden` and a real
      // browser at the default viewport shows the table. Its verbs sit behind
      // a row menu.
      const row = page.locator("tr").filter({ hasText: "e2e integration" });
      await row.getByRole("button", { name: /actions/i }).click();
      await page.getByRole("button", { name: /^delete$/i }).click();
      await page
        .getByRole("dialog")
        .filter({ hasText: /delete/i })
        .getByRole("button", { name: /delete/i })
        .first()
        .click();
      await expect(page.getByText("e2e integration").first()).toBeHidden({
        timeout: 15_000,
      });

      const refused = await anonymous.get("/api/v1/session", {
        headers: { "X-API-Key": key },
      });
      expect(refused.status()).toBe(401);
    } finally {
      await anonymous.dispose();
    }
  });

  test("the public surface refuses a key that was never issued", async ({
    playwright,
    baseURL,
  }) => {
    const anonymous = await playwright.request.newContext({ baseURL });
    try {
      const res = await anonymous.get("/api/v1/session", {
        headers: { "X-API-Key": "wa_live_not_a_real_key_at_all_000000" },
      });
      expect(res.status()).toBe(401);
      // One message for every reason. "Invalid **or** expired" is deliberate:
      // an enumerating error would let a caller distinguish a key that once
      // existed from one that never did, which is a probe.
      const body = await res.json();
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(body.error.message).toBe("Invalid or expired API key");
    } finally {
      await anonymous.dispose();
    }
  });
});

/**
 * Last in the file on purpose: it invalidates the stored session, so every
 * spec that runs afterwards in the same worker would be signed out.
 *
 * "Sign out on every device" rather than a password change, deliberately. Both
 * bump the same `sessionVersion` counter and that counter is the thing under
 * test — but a password change leaves the account holding a value no later run
 * can know if this spec dies between rotating it and rotating it back, and an
 * E2E suite that can strand its own fixture is not one you can run twice. The
 * password-change path is covered where it is cheap to undo:
 * `tests/integration/credentialRoutes.test.js`.
 */
test.describe("revoking sessions reaches the browser that is already open", () => {
  test("a second window is signed out the moment sessions are revoked", async ({
    page,
    browser,
  }) => {
    // A second window on the same account, holding a token minted under the
    // current generation.
    const other = await browser.newContext({ storageState: STORAGE_STATE });
    const otherPage = await other.newPage();
    try {
      await otherPage.goto("/queue");
      await expect(otherPage).not.toHaveURL(/\/auth\/login/);

      await page.goto("/settings");
      await page
        .getByRole("button", { name: /sign out on every device/i })
        .click();
      const confirmDialog = page
        .getByRole("dialog")
        .filter({ hasText: /sign out/i });
      if (await confirmDialog.count()) {
        await confirmDialog
          .getByRole("button", { name: /sign out|confirm|yes/i })
          .first()
          .click();
      }

      // The other window's token was minted under the previous generation. A
      // reload is what an operator does next, and it has to land on login
      // rather than on a page that renders and then silently fails every
      // request behind it.
      await expect(async () => {
        await otherPage.reload();
        await expect(otherPage).toHaveURL(/\/auth\/login/, { timeout: 5_000 });
      }).toPass({ timeout: 20_000 });

      // And this window too — revoking "every device" includes the one that
      // asked, or the operator is left believing they are the exception.
      await expect(async () => {
        await page.goto("/queue");
        await expect(page).toHaveURL(/\/auth\/login/, { timeout: 5_000 });
      }).toPass({ timeout: 20_000 });
    } finally {
      await other.close();
      // Re-establish the session this spec deliberately destroyed, and write
      // it back where `auth.setup.js` left it.
      //
      // Without this the suite is order-dependent in the worst way: every spec
      // that sorts after `credentials` — `dashboard`, `session`, `share`,
      // `upload` — runs signed out and fails on a locator, which reads as
      // twenty broken features rather than one spec that revoked the session
      // on purpose. Restoring here is also what makes this file safe to run on
      // its own or in `--grep`.
      await signIn(page, ADMIN);
      await page.context().storageState({ path: STORAGE_STATE });
    }
  });
});

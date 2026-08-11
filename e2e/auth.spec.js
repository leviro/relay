import { expect, test } from "@playwright/test";
import { AUTH_SPEC_ADMIN as ADMIN, signIn } from "./fixtures.js";

/**
 * Signing in, in a real browser.
 *
 * The integration suite already asserts what `/api/auth/login` returns. What
 * only a browser can answer is whether the *app* works: whether the SPA sends
 * the CSRF token it was given, whether the cookie the server set comes back on
 * the next navigation, whether a protected route actually redirects, and
 * whether the session survives a reload. Each of those is a place where the
 * server can be perfectly correct and the app still unusable.
 *
 * These specs use their own operator account and are the only ones that sign
 * in for real — the login limiter allows five attempts per fifteen minutes
 * against `(ip, username)`, and every spec in a run comes from the same
 * address. Everything else reuses the session `auth.setup.js` stored. Keep the
 * number of sign-ins here small for the same reason.
 */

test.describe("the login page", () => {
  test("an unauthenticated visit to a protected route lands on login", async ({
    page,
  }) => {
    await page.goto("/queue");
    await expect(page).toHaveURL(/\/auth\/login/);
    await expect(page.getByLabel(/username/i)).toBeVisible();
  });

  test("the password field is masked", async ({ page }) => {
    await page.goto("/auth/login");
    await expect(page.getByLabel(/password/i)).toHaveAttribute(
      "type",
      "password",
    );
  });

  test("a wrong password is refused, on the page, without a crash", async ({
    page,
  }) => {
    await page.goto("/auth/login");
    await page.getByLabel(/username/i).fill(ADMIN.username);
    await page.getByLabel(/password/i).fill("definitely-not-the-password");
    await page.getByRole("button", { name: /sign in|log ?in/i }).click();

    // Still on the login page, with something visible said about it.
    await expect(page).toHaveURL(/\/auth\/login/);
    await expect(
      page.getByRole("alert").or(page.locator(".alert")),
    ).toBeVisible();
  });
});

test.describe("the session", () => {
  test("signing in gets in, survives a reload, and leaves no readable cookie", async ({
    page,
  }) => {
    // Three assertions in one test on purpose: each needs a fresh sign-in, and
    // one sign-in per assertion walks into the login limiter. They are also
    // one property — "the session works" — rather than three.
    await signIn(page, ADMIN);

    // The cookie is `HttpOnly`, so a reload is the only way to observe that it
    // is being sent back: nothing in the page can read it.
    await page.reload();
    await expect(page).not.toHaveURL(/\/auth\/login/);

    // And that is the point of `HttpOnly`: an XSS on the dashboard must not be
    // able to walk off with the session.
    const visible = await page.evaluate(() => document.cookie);
    expect(visible).not.toContain("auth_token");
  });

  test("signing out returns to the login page and does not come back", async ({
    page,
  }) => {
    await signIn(page, ADMIN);

    // The control is in the sidebar or the mobile menu depending on width;
    // either is fine, so long as one exists.
    await page
      .getByRole("button", { name: /log ?out|sign out/i })
      .first()
      .click();

    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 15_000 });

    // And going back does not restore the session — the cookie is gone, not
    // merely navigated away from.
    await page.goto("/queue");
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});

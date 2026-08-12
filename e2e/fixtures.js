import { expect } from "@playwright/test";

/**
 * The two operator accounts this run seeded.
 *
 * Read from the environment rather than written here, because they are
 * generated per run by `playwright.config.js`. A spec that hard-coded one
 * would be a password in the repository.
 *
 * There are two because the login limiter counts against `(ip, username)` and
 * allows five attempts per fifteen minutes. Every spec comes from the same
 * address, so a single shared account makes the sixth sign-in of the run a
 * 429 — and the failure reads as "login is broken" rather than "the limiter
 * works". `ADMIN` signs in once, in `auth.setup.js`, and every other spec
 * reuses that stored session; `AUTH_SPEC_ADMIN` belongs to the specs that
 * exercise the login form itself.
 */
export const ADMIN = {
  username: process.env.E2E_ADMIN_USERNAME ?? "e2e-operator",
  password: process.env.E2E_ADMIN_PASSWORD ?? "",
};

export const AUTH_SPEC_ADMIN = {
  username: process.env.E2E_AUTH_USERNAME ?? "e2e-auth",
  password: process.env.E2E_AUTH_PASSWORD ?? "",
};

/** Where `auth.setup.js` leaves the signed-in browser state. */
export const STORAGE_STATE = "test-results/.auth/operator.json";

/**
 * Sign in through the form, the way an operator does.
 *
 * Not by setting a cookie: the login form is where the CSRF double-submit, the
 * SPA's `X-Requested-With` header and the cookie attributes all have to work
 * together, and injecting a session skips exactly that.
 *
 * @param {import("@playwright/test").Page} page
 * @param {{username: string, password: string}} [credentials]
 */
export async function signIn(page, credentials = ADMIN) {
  await page.goto("/auth/login");
  await page.getByLabel(/username/i).fill(credentials.username);
  // `#password`, not `getByLabel(/password/i)`: `PasswordGateProvider` wraps
  // the whole app, so its (closed) confirmation dialog puts a second field
  // labelled "Confirm your password" in the DOM on every route — including
  // this one. A regex label match resolves to both and Playwright refuses.
  await page.locator("#password").fill(credentials.password);
  await page.getByRole("button", { name: /sign in|log ?in/i }).click();
  // `not.toHaveURL(/auth\/login/)`, not a positive pattern for "anywhere
  // else": `/\/(?!auth\/login)/` looks like it means that and matches the `//`
  // in `http://` — so it passes on the login page itself, and the helper
  // returns before the redirect has landed. Every spec that then does
  // something to "the app" is really doing it to the login page.
  await expect(page).not.toHaveURL(/\/auth\/login/);
}

export default { ADMIN, AUTH_SPEC_ADMIN, STORAGE_STATE, signIn };

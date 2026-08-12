import { test as setup } from "@playwright/test";
import { ADMIN, STORAGE_STATE, signIn } from "./fixtures.js";

/**
 * Sign in once, and let every other spec reuse the session.
 *
 * Two reasons, and the second is the one that bites. Signing in per test is
 * slow, and — because the login limiter allows five attempts per fifteen
 * minutes against `(ip, username)` and every spec comes from the same address
 * — the sixth spec of the run is answered 429. The failure then reads as
 * "login is broken" rather than "the limiter is working", which is the worst
 * kind of red.
 *
 * Reusing a stored session is also what a browser actually does: an operator
 * signs in once a day, not once per page.
 */
setup("authenticate", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.context().storageState({ path: STORAGE_STATE });
});

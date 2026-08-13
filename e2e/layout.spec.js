import { expect, test } from "@playwright/test";

/**
 * No page is wider than the phone it is on.
 *
 * This is here because it cannot be caught by reading a diff. Horizontal
 * overflow is one element somewhere in a tree — an unbreakable URL, a `shrink-0`
 * beside a long translation, a table that forgot its scroll container — and the
 * page it breaks looks completely normal on the laptop it was written on. What
 * the operator sees instead is the whole layout shifted sideways: the sticky
 * header stops at the viewport edge with a blank strip beside it, and the
 * bottom navigation goes with it.
 *
 * Two dimensions matter and both are checked, because they fail differently:
 *
 * - **Width.** 360px is the common Android portrait width; 320 is the
 *   narrowest this app is expected to survive. Neither is declared as a floor
 *   in the stylesheet — a `min-width` there overflows the viewport rather than
 *   protecting anything, which is the bug this file was written to catch — so
 *   the commitment lives here, in what is asserted.
 * - **Direction.** Arabic is not English mirrored. Its strings are longer in
 *   most of this app's labels, and a row that fits "Reconnect" does not
 *   necessarily fit "إعادة الاتصال" — so a page can overflow in one locale and
 *   not the other, which is exactly what happened here.
 *
 * A failure names the widest offending element rather than only the page, since
 * "some page is 40px too wide" is not something you can act on.
 */

/** The pages an operator actually lands on. Routes, from `App.jsx`. */
const PAGES = [
  "/",
  "/compose",
  "/queue",
  "/scheduled",
  "/calendar",
  "/contacts",
  "/session",
  "/settings/proxy",
  "/gallery",
  "/campaign",
  "/telegram",
  "/settings",
  "/logs",
  "/templates",
  "/backups",
  "/api-access",
  "/webhooks",
  "/mirroring",
];

/** The narrowest width `public/css/input.css` commits to, and a real phone. */
const WIDTHS = [
  { label: "320px floor", width: 320 },
  { label: "360px phone", width: 360 },
];

/**
 * Find what is sticking out, in the browser.
 *
 * `documentElement.scrollWidth` answers *whether* the page overflows;
 * on its own it does not say what caused it, and `body` carries
 * `overflow-x: hidden`, which clips the scrollbar without making the element
 * inside any narrower. So this walks the tree and reports the elements whose
 * own right edge (left, in RTL) is past the viewport — skipping ancestors of
 * an offender, since a container is only wide because of its contents.
 */
const OVERFLOWING = `(() => {
  const limit = document.documentElement.clientWidth;
  const root = document.querySelector("main");
  if (!root) return ["no <main>: the page did not render"];

  /**
   * Whether this element is inside something that scrolls its own overflow.
   *
   * The app's tables and tab strips are deliberately wider than the screen
   * inside an \`overflow-x: auto\` wrapper — that arrangement *is* the fix, so
   * a tab sitting off the right edge of a scroll strip is correct and the
   * check has to walk up to see it. Testing only the element's own
   * \`overflow-x\` reported every status tab on the Queue as a defect.
   */
  const scrolls = (el) => {
    for (let node = el; node && node !== root.parentElement; node = node.parentElement) {
      const x = getComputedStyle(node).overflowX;
      if (x === "auto" || x === "scroll") return true;
    }
    return false;
  };

  const guilty = [];
  for (const el of root.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    // Taken out of the flow, so its position says nothing about the page's
    // width — a popover or a portalled menu pins itself to the viewport.
    if (style.position === "fixed" || style.position === "absolute") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    if (Math.round(Math.max(rect.right - limit, -rect.left)) <= 1) continue;
    if (scrolls(el)) continue;
    guilty.push(el);
  }

  // Report the innermost offender only. A card is wide because something in
  // it is wide, and naming the card sends you looking in the wrong place.
  return guilty
    .filter((el) => !guilty.some((other) => other !== el && el.contains(other)))
    .slice(0, 6)
    .map((el) => {
      const rect = el.getBoundingClientRect();
      const past = Math.round(Math.max(rect.right - limit, -rect.left));
      const classes =
        typeof el.className === "string" && el.className.trim()
          ? "." + el.className.trim().split(/\\s+/).slice(0, 4).join(".")
          : "";
      return (
        past + "px past — " + el.tagName.toLowerCase() + classes +
        " — " + (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 70)
      );
    });
})()`;

for (const { label, width } of WIDTHS) {
  for (const locale of ["en", "ar"]) {
    test.describe(`${label}, ${locale}`, () => {
      test.use({ viewport: { width, height: 780 } });

      for (const route of PAGES) {
        test(`${route} fits`, async ({ page }) => {
          // Set before the first paint the app performs: `theme-init.js` reads
          // this to stamp `lang`/`dir` on `<html>`, so flipping it afterwards
          // would measure a layout that was built for the other direction.
          await page.addInitScript(
            (value) =>
              window.localStorage.setItem("wa-scheduler-locale", value),
            locale,
          );
          await page.goto(route);
          // Something from the page itself, not the shell — otherwise this
          // measures the skeleton while the real content is still arriving.
          await page.waitForLoadState("networkidle");

          const offenders = await page.evaluate(OVERFLOWING);
          expect(
            offenders,
            `${route} (${locale}, ${width}px) has content past the viewport`,
          ).toEqual([]);

          // The shell as well as the content: a sticky header inside a
          // too-wide document is the symptom the operator actually described
          // — the bar stops short and a blank strip sits beside it.
          const [scrollWidth, clientWidth] = await page.evaluate(() => [
            document.documentElement.scrollWidth,
            document.documentElement.clientWidth,
          ]);
          expect(
            scrollWidth,
            `${route} (${locale}, ${width}px) scrolls sideways`,
          ).toBeLessThanOrEqual(clientWidth + 1);
        });
      }
    });
  }
}

import { expect, test } from "@playwright/test";

/**
 * The journey the whole app exists for: write a message, schedule it, see it
 * in the queue.
 *
 * The layers below this each hold one piece still. The client suite mocks the
 * API, so it cannot tell you the request satisfies CSRF or that the server
 * accepts the body it builds. The integration suite calls the endpoint
 * directly, so it cannot tell you a person can reach it. Only a browser
 * against the real server exercises the bundle, the double-submit token, the
 * cookie, the router, the controller, MongoDB and BullMQ in one motion.
 *
 * **Nothing is ever sent.** The E2E server runs `WORKER_MODE=separate` with no
 * worker, so a queued job sits in an ephemeral Redis until the run ends and
 * Baileys is never loaded — there is no socket to WhatsApp to send it down.
 * The recipient is `201000000000@s.whatsapp.net`, the placeholder the Compose
 * field itself suggests: a JID, correctly shaped, that addresses nobody.
 *
 * Queueing while disconnected is not a workaround for the test environment; it
 * is what the app does. The submit button says "Queue — WhatsApp Offline" and
 * `messageProcessor` throws `"WhatsApp is not connected"` so BullMQ retries
 * once the socket comes back. An operator composes during an outage and the
 * message goes when the connection does.
 */

/** A JID that is well-formed and belongs to nobody. */
const NOWHERE = "201000000000@s.whatsapp.net";

/**
 * The confirmation banner, matched on the verb rather than the sentence.
 *
 * The server sends its own English message and the page prefers it over the
 * locale key, so there are two possible wordings for the same outcome
 * ("Message queued for sending" / "Message queued successfully.") and pinning
 * either one makes this a test of copy.
 */
const confirmation = (page, verb) =>
  page.getByRole("status").filter({ hasText: verb });

/** Distinct per test, so the queue assertions cannot match a previous one. */
const uniqueText = (label) => `E2E ${label} ${Date.now()}`;

/**
 * The most recent queue row for our placeholder recipient.
 *
 * Keyed on the recipient, because that is what a queue row shows: the tables
 * in this app keep their rows human and move the id, the full message and the
 * timestamps into the details dialog. Rows are newest-first, so `.first()` is
 * the one this test just created.
 */
const queueRow = (page) =>
  page.locator("tr", { hasText: "201000000000" }).first();

/**
 * Fill in Compose: pick the Custom JID target, address it, write the message.
 *
 * The Custom JID tab rather than a contact picker on purpose — the directory
 * is empty on a machine with no WhatsApp session, so every other tab offers
 * nothing to choose. This one takes a JID typed by hand, which is exactly the
 * escape hatch it exists to be.
 */
async function composeTo(page, text) {
  await page.goto("/compose");
  await page.getByRole("button", { name: /custom jid/i }).click();
  await page.getByPlaceholder(/@s\.whatsapp\.net/).fill(NOWHERE);
  await page.getByPlaceholder(/type your message/i).fill(text);
}

test.describe("composing a message", () => {
  test("an immediate send is queued while WhatsApp is offline", async ({
    page,
  }) => {
    const text = uniqueText("immediate");
    await composeTo(page, text);

    // The button names the outcome, which is the point: an operator who is
    // disconnected should not be told "Send Now" about something that will
    // not go now.
    const submit = page.getByRole("button", {
      name: /queue — whatsapp offline/i,
    });
    await expect(submit).toBeEnabled();
    await submit.click();

    await expect(confirmation(page, /queued/i)).toBeVisible();
  });

  test("a scheduled send reaches the Scheduled view", async ({ page }) => {
    const text = uniqueText("scheduled");
    await composeTo(page, text);

    // The toggle fills in a default time when it is turned on, so an operator
    // who forgets to pick one still gets a valid schedule rather than a
    // disabled button with no explanation.
    await page.getByText(/schedule later/i).click();
    const when = page.locator('input[type="datetime-local"]');
    await expect(when).toHaveValue(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);

    await page.getByRole("button", { name: /schedule message/i }).click();
    await expect(confirmation(page, /scheduled/i)).toBeVisible();

    await page.goto("/scheduled");
    await expect(page.getByText(text, { exact: false })).toBeVisible();
  });

  test("what was scheduled is what the queue holds", async ({ page }) => {
    // The message text is carried through Compose's FormData, the controller,
    // the MessageQueue document and the DTO before it can be read back. Any
    // one of those dropping it produces a row addressed to the right person
    // with the wrong words in it, and nothing errors anywhere.
    //
    // The text is read from the **details dialog**, not from the row — a queue
    // row deliberately shows the recipient and nothing technical, and the full
    // message lives behind the click. Asserting on the row would be asserting
    // the opposite of the design.
    const text = uniqueText("verbatim");
    await composeTo(page, text);
    await page.getByText(/schedule later/i).click();
    await page.getByRole("button", { name: /schedule message/i }).click();
    await expect(confirmation(page, /scheduled/i)).toBeVisible();

    await page.goto("/queue");
    await queueRow(page).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(text, { exact: false })).toBeVisible();
  });

  test("an empty message cannot be submitted", async ({ page }) => {
    // Disabled here rather than refused on click: unlike a campaign there is
    // only one thing that can be missing, so the button's state says it.
    await page.goto("/compose");
    await page.getByRole("button", { name: /custom jid/i }).click();
    await page.getByPlaceholder(/@s\.whatsapp\.net/).fill(NOWHERE);

    await expect(
      page.getByRole("button", { name: /queue|send now/i }),
    ).toBeDisabled();
  });

  test("a message with no recipient cannot be submitted", async ({ page }) => {
    await page.goto("/compose");
    await page.getByRole("button", { name: /custom jid/i }).click();
    await page.getByPlaceholder(/type your message/i).fill("Hello");

    await expect(
      page.getByRole("button", { name: /queue|send now/i }),
    ).toBeDisabled();
  });

  test("the page does not throw while a send is in flight", async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await composeTo(page, uniqueText("quiet"));
    await page
      .getByRole("button", { name: /queue — whatsapp offline/i })
      .click();
    await expect(confirmation(page, /queued/i)).toBeVisible();

    expect(errors).toEqual([]);
  });
});

test.describe("the queue view", () => {
  test("clicking a row opens its details rather than navigating away", async ({
    page,
  }) => {
    // The kit every table in this app uses: the row stays human — the
    // recipient, and nothing else — and the technical id, the full text and
    // the timestamps live behind the click, in a dialog, without leaving the
    // list the operator was scanning.
    const text = uniqueText("details");
    await composeTo(page, text);
    await page.getByText(/schedule later/i).click();
    await page.getByRole("button", { name: /schedule message/i }).click();
    await expect(confirmation(page, /scheduled/i)).toBeVisible();

    await page.goto("/queue");
    await queueRow(page).click();

    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\/queue/);
  });

  test("the row names the recipient, not the message", async ({ page }) => {
    // Stated as its own assertion because it is a rule, not an accident: a
    // table full of message bodies is unreadable, and `recipientIdentity.js`
    // is the single place that decides what to print for a job.
    const text = uniqueText("row shape");
    await composeTo(page, text);
    await page.getByText(/schedule later/i).click();
    await page.getByRole("button", { name: /schedule message/i }).click();
    await expect(confirmation(page, /scheduled/i)).toBeVisible();

    await page.goto("/queue");
    const row = queueRow(page);
    await expect(row).toBeVisible();
    await expect(row).not.toContainText(text);
  });

  test("a scheduled message can be cancelled, and is gone afterwards", async ({
    page,
  }) => {
    // Cancelling is the verb an operator reaches for under time pressure — a
    // message going to the wrong person, noticed just after the click — so it
    // has to be reachable from the list and it has to actually remove the job
    // rather than only the row.
    //
    // A tall viewport, because /scheduled accumulates every send this run has
    // made and the card this test needs ends up near the bottom of it. Where
    // the row menu opens when it is close to an edge is its own question, with
    // its own test (`client/tests/ActionMenu.test.jsx`); making *this* test
    // depend on it makes a cancel assertion fail for a layout reason.
    await page.setViewportSize({ width: 1280, height: 1600 });
    const text = uniqueText("cancel me");
    await composeTo(page, text);
    await page.getByText(/schedule later/i).click();
    await page.getByRole("button", { name: /schedule message/i }).click();
    await expect(confirmation(page, /scheduled/i)).toBeVisible();

    // The Scheduled view is cards, not a table, and each carries its own
    // "Actions for message <id>" menu. Find the card holding this message and
    // use *its* menu — clicking the first one on the page would cancel a
    // different test's send and this one would then pass by coincidence.
    await page.goto("/scheduled");
    const menus = page.getByRole("button", { name: /^Actions for message/ });
    // `count()` does not auto-wait, so it has to follow something that does —
    // otherwise it reads zero off a list that has not loaded yet.
    await expect(menus.first()).toBeVisible();

    const card = page
      .locator("div")
      .filter({ hasText: text })
      .filter({ has: menus })
      .last();
    await card.getByRole("button", { name: /^Actions for message/ }).click();

    // The open menu, not the page. `ActionMenu` portals its list to
    // `document.body` and positions it `fixed`, so a page-wide
    // `getByRole("button", {name: /^cancel$/})` can resolve to an item in some
    // other row's rendering — visible to Playwright, off-viewport, and
    // unclickable, which times out looking like the app hung.
    const openMenu = page.locator("body > ul.menu");
    await expect(openMenu).toBeVisible();
    await openMenu.getByRole("button", { name: /^cancel$/i }).click();

    // Confirmed first, because a cancelled send cannot be un-cancelled.
    //
    // Three of this dialog's buttons are named "Cancel…" — the dismiss button,
    // the destructive one, and the backdrop's "Cancel and close dialog" — so a
    // loose `/cancel/i` matches whichever happens to be first or last in the
    // DOM and the test silently dismisses instead of confirming. Named exactly.
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel message" }).click();

    // Gone from the list, and still gone after a reload.
    //
    // The reload is the half that matters: a page which merely stopped
    // rendering the row would pass the first check while the job sat in the
    // queue, and this test exists because "cancel" has to remove the *job*.
    // Deliberately not an absolute count of every card on the page — every
    // other spec in this run schedules its own sends, and a shared list that
    // other tests are writing to makes `before - 1` a race rather than an
    // assertion.
    await expect(page.getByText(text, { exact: false })).toHaveCount(0, {
      timeout: 10_000,
    });
    await page.reload();
    await expect(menus.first()).toBeVisible();
    await expect(page.getByText(text, { exact: false })).toHaveCount(0);
  });
});

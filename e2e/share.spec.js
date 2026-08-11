import { expect, test } from "@playwright/test";

/**
 * Sharing into the app from the OS share sheet.
 *
 * The one flow in this repository that cannot be tested below the browser at
 * all. Its whole shape is browser machinery: the OS sends a **cross-origin
 * multipart POST** at `/share-target`, no page can receive one, so the service
 * worker answers it, parks the payload in Cache Storage under a one-time id
 * and redirects to `/share?id=…`. Jest has no service worker, no Cache Storage
 * and no navigation, so none of that is reachable from there.
 *
 * A browser cannot make the *OS* share something, and Web Share Target is
 * Chromium-only. What it can do is make the exact request the OS makes — a
 * form POST to the declared action, with the declared field names, from this
 * origin — which is everything downstream of the share sheet. The share sheet
 * itself, the one part left out, is the browser's.
 *
 * **Both legs are covered, and which one runs depends on the worker.** With
 * the worker in control the POST never reaches the network. Without it — the
 * first launch after install — Express answers, and all it may do is redirect
 * to an explanation: accepting the files there would upload them to the server
 * before the operator has chosen anything.
 */

/** The manifest's declared field names. Wrong ones mean a silent empty share. */
const FIELDS = { title: "title", text: "text", url: "url", files: "files" };

/**
 * Submit a real form POST at `/share-target`, the way the OS does.
 *
 * A form navigation rather than `fetch`: the share arrives as a top-level
 * navigation, which is what makes it unable to carry a CSRF token and what
 * puts it ahead of the CSRF middleware on the server. A `fetch` would take a
 * different path through the worker and prove less.
 */
async function shareIntoApp(page, { text = "", withFile = false } = {}) {
  await page.evaluate(
    ({ fields, text: shared, withFile: attach }) => {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "/share-target";
      form.enctype = "multipart/form-data";

      const field = (name, value) => {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      };
      field(fields.title, "Shared from a test");
      field(fields.text, shared);

      if (attach) {
        const file = document.createElement("input");
        file.type = "file";
        file.name = fields.files;
        const data = new DataTransfer();
        data.items.add(
          new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "shared.png", {
            type: "image/png",
          }),
        );
        file.files = data.files;
        form.append(file);
      }

      document.body.append(form);
      form.submit();
    },
    { fields: FIELDS, text, withFile },
  );
}

/** Wait until the service worker controls the page, or give up saying so. */
async function workerInControl(page) {
  return page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const registration = await navigator.serviceWorker.ready.catch(() => null);
    if (!registration) return false;
    // `ready` resolves on activation, which is a step before control: the
    // first load of a page is never controlled by the worker it just
    // registered.
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return Boolean(navigator.serviceWorker.controller);
  });
}

test.describe("the share target", () => {
  test("a share carrying only text lands on the share screen", async ({
    page,
  }) => {
    await page.goto("/");
    await workerInControl(page);

    await shareIntoApp(page, { text: "Look at this" });
    await page.waitForURL(/\/share(\?|$)/);

    // Either leg is a pass here — what must never happen is a browser error
    // page, a 405, or a CSRF rejection. The two legs are told apart below.
    await expect(page.locator("body")).toBeVisible();
  });

  test("only an id travels in the URL, never the shared content", async ({
    page,
  }) => {
    // A query string or a `data:` URL big enough for a shared video would put
    // the file in history, in the referrer and in every log on the way.
    await page.goto("/");
    const controlled = await workerInControl(page);
    test.skip(!controlled, "the service worker is not controlling the page");

    await shareIntoApp(page, { text: "secret-marker-9f2a", withFile: true });
    await page.waitForURL(/\/share\?/);

    const url = new URL(page.url());
    expect(url.searchParams.get("id")).toBeTruthy();
    expect(page.url()).not.toContain("secret-marker-9f2a");
    expect(page.url()).not.toContain("shared.png");
    expect(page.url()).not.toContain("data:");
  });

  test("shared text with no files goes straight to Compose, already filled in", async ({
    page,
  }) => {
    // The chooser is skipped only when there is genuinely one destination, and
    // text with no files can only go to Compose — asking would be a question
    // with one answer. The text having survived Cache Storage, the redirect
    // and the hand-off is the whole point of the flow.
    await page.goto("/");
    const controlled = await workerInControl(page);
    test.skip(!controlled, "the service worker is not controlling the page");

    await shareIntoApp(page, { text: "carried-through-4b1c" });

    await page.waitForURL(/\/compose/);
    await expect(page.getByPlaceholder(/type your message/i)).toHaveValue(
      /carried-through-4b1c/,
    );
  });

  test("nothing is sent — the operator is offered destinations", async ({
    page,
  }) => {
    // A share is "here is a photo", not "send this to someone". The recipient
    // is always picked by hand afterwards.
    await page.goto("/");
    const controlled = await workerInControl(page);
    test.skip(!controlled, "the service worker is not controlling the page");

    await shareIntoApp(page, { text: "where to?", withFile: true });
    await page.waitForURL(/\/share\?/);

    await expect(
      page.getByRole("link", { name: /compose|gallery/i }).first(),
    ).toBeVisible();
  });

  test("the server's own leg explains rather than accepting the files", async ({
    page,
    context,
  }) => {
    // The fallback, forced by asking the server directly with no worker in the
    // way. It is mounted ahead of the CSRF middleware — a cross-origin POST
    // from the OS can never carry a token — so the thing to prove is that it
    // is reachable *and* that all it does is redirect to an explanation.
    const response = await context.request.post("/share-target", {
      multipart: { title: "From the OS", text: "hello" },
      maxRedirects: 0,
    });

    expect(response.status()).toBe(303);
    expect(response.headers().location).toBe("/share?error=unavailable");
  });

  test("the manifest offers the app for the types the server accepts", async ({
    page,
  }) => {
    // A wildcard like `image/*` puts the app in the share sheet for files the
    // upload endpoint then refuses — the share arrives, the operator picks a
    // destination, and only then is it rejected.
    const manifest = await page.request.get("/manifest.webmanifest");
    const body = await manifest.json();

    expect(body.share_target).toMatchObject({
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
    });
    const accept = body.share_target.params.files.flatMap((f) => f.accept);
    expect(accept.length).toBeGreaterThan(0);
    for (const type of accept) expect(type).not.toContain("*");
  });
});

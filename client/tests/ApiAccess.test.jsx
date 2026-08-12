import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fail, mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The page that mints API keys.
 *
 * A key here outlives the browser session that created it and can send
 * WhatsApp messages as this account without ever touching the dashboard, so
 * three properties are worth holding down at the UI level — the server
 * enforces all three, but a client that got them wrong would either lock the
 * operator out of a working feature or hand them a key they never see again:
 *
 * 1. **Creating one asks for the password**, even though the session is
 *    already authenticated. The threat is an unlocked dashboard, not a stolen
 *    cookie.
 * 2. **The key is shown exactly once.** There is no plaintext copy anywhere
 *    afterwards, so the dialog that shows it is the only chance — and it must
 *    not be reachable again by reopening anything.
 * 3. **`PASSWORD_REQUIRED` from the server re-opens the prompt** rather than
 *    surfacing as an error. The confirmation expires server-side on its own
 *    schedule, and an operator who is told "unauthorized" for a session they
 *    are plainly signed into has no idea what to do next.
 */

const { api } = mockPageBoundaries();
// Both imported *after* the mocks: `PasswordGate` reads `lib/api.js`, so a
// static import would bind it to the real module and its prompt would submit
// into nothing.
const ApiAccess = (await import("../src/pages/ApiAccess.jsx")).default;
const { PasswordGateProvider } = await import(
  "../src/components/PasswordGate.jsx"
);

/** The page inside the gate that guards it, the way the app mounts them. */
const Gated = () => (
  <PasswordGateProvider>
    <ApiAccess />
  </PasswordGateProvider>
);

const TOKENS = [
  {
    id: "k1",
    name: "Billing integration",
    key_prefix: "wa_live_abcd",
    is_active: true,
    created_at: "2026-08-01T10:00:00.000Z",
    expires_at: null,
    usage_count: 42,
    max_requests: 1000,
    rate_limit: 100,
    allowedIps: [],
  },
  {
    id: "k2",
    name: "Retired key",
    key_prefix: "wa_live_wxyz",
    is_active: false,
    created_at: "2026-07-01T10:00:00.000Z",
    usage_count: 7,
    rate_limit: 100,
    allowedIps: [],
  },
];

const NEW_KEY = "wa_live_0123456789abcdef0123456789abcdef";

function stubApi(overrides = []) {
  routeApi(api, [...overrides, ["/api/auth/tokens", () => ok(TOKENS)]]);
}

/**
 * Render and wait for the list.
 *
 * `findAllByText`, not `findByText`: the page renders a card list for phones
 * (`md:hidden`) *and* a table for wider screens, and jsdom applies no CSS — so
 * every key is in the DOM twice. Assertions below scope to one or the other
 * rather than pretending there is one.
 */
async function renderPage(overrides) {
  stubApi(overrides);
  const result = renderWithProviders(<Gated />);
  await screen.findAllByText("Billing integration");
  return result;
}

/** The card for a key — the mobile rendering, which carries the row menu. */
function card(name) {
  return screen
    .getAllByText(name)
    .map((node) => node.closest("article"))
    .find(Boolean);
}

/** The last request to a path, by method. */
function lastCall(fragment, method = "GET") {
  const call = api.mock.calls.findLast(
    ([url, init]) =>
      String(url).includes(fragment) && (init?.method ?? "GET") === method,
  );
  if (!call) throw new Error(`No ${method} to ${fragment}`);
  return call;
}

/** Fill the create form and submit it. */
async function submitCreateForm(user, name = "New integration") {
  await user.click(
    screen.getByRole("button", { name: /new (api )?key|create/i }),
  );
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getAllByRole("textbox")[0], name);
  await user.click(
    within(dialog).getByRole("button", { name: /create|generate/i }),
  );
}

/** Answer the password prompt, whichever dialog is currently carrying it. */
async function confirmPassword(user, password = "correct-horse") {
  const field = await screen.findByLabelText(/password/i);
  await user.type(field, password);
  const prompt = field.closest("dialog");
  await user.click(
    within(prompt).getByRole("button", { name: /confirm|continue|ok/i }),
  );
}

beforeEach(() => {
  // The gate remembers a confirmation per browser session, and jsdom's
  // sessionStorage outlives a render — so without this the second test in the
  // file never sees the prompt the first one satisfied.
  window.sessionStorage.clear();
});

describe("what the list shows", () => {
  test("a key is identified by its prefix, never by its value", async () => {
    await renderPage();

    expect(screen.getAllByText(/wa_live_abcd/).length).toBeGreaterThan(0);
    // The full key exists nowhere on this page. If it did, "shown once" would
    // be a claim the UI itself contradicts.
    expect(document.body.textContent).not.toContain(NEW_KEY);
  });

  test("a revoked key stays listed and says so", async () => {
    await renderPage();

    // Deactivating is not deleting: the usage history is the reason to keep
    // the row, and an operator who cannot see a disabled key cannot tell it
    // from one that was never created.
    expect(card("Retired key")).toBeTruthy();
    expect(screen.getAllByText(/revoked|inactive/i).length).toBeGreaterThan(0);
  });

  test("a failed load says why rather than showing no keys", async () => {
    routeApi(api, [["/api/auth/tokens", () => fail("Database is away")]]);
    renderWithProviders(<Gated />);

    expect(await screen.findByText(/database is away/i)).toBeVisible();
  });
});

describe("minting a key", () => {
  test("asks for the password before anything is posted", async () => {
    const user = userEvent.setup();
    await renderPage([
      ["/api/auth/csrf", () => ok({})],
      ["/auth/confirm-password", () => ok({ confirmed: true })],
      [
        "/api/auth/tokens",
        (_url, init) =>
          init?.method === "POST"
            ? ok({ id: "k3", token: NEW_KEY })
            : ok(TOKENS),
      ],
    ]);

    await submitCreateForm(user);

    // The prompt is up and the POST has not happened.
    await screen.findByLabelText(/password/i);
    expect(() => lastCall("/api/auth/tokens", "POST")).toThrow();
  });

  test("shows the key once, and the list never shows it again", async () => {
    const user = userEvent.setup();
    await renderPage([
      ["/auth/confirm-password", () => ok({ confirmed: true })],
      [
        "/api/auth/tokens",
        (_url, init) =>
          init?.method === "POST"
            ? ok({ id: "k3", token: NEW_KEY })
            : ok(TOKENS),
      ],
    ]);

    await submitCreateForm(user, "Reporting");
    await confirmPassword(user);

    await waitFor(() => {
      const [, init] = lastCall("/api/auth/tokens", "POST");
      expect(JSON.parse(init.body)).toMatchObject({ name: "Reporting" });
    });

    // The one moment the plaintext key exists in the UI.
    expect(await screen.findByText(NEW_KEY)).toBeVisible();

    // And it is gone from the document once that dialog is dismissed. A closed
    // `<dialog>` is only `display: none`, so leaving the state set would keep
    // the plaintext key in the page for the rest of the session.
    const shown = screen.getByText(NEW_KEY).closest("dialog");
    // `getAllBy…[0]`: the dialog carries a labelled backdrop button as well as
    // its own Done, and both are "close this".
    await user.click(
      within(shown).getAllByRole("button", { name: /^done$/i })[0],
    );
    await waitFor(() =>
      expect(screen.queryByText(NEW_KEY)).not.toBeInTheDocument(),
    );
  });

  /**
   * The server's confirmation expires on its own schedule, so a browser that
   * believes it is still confirmed will be told otherwise mid-request. Showing
   * that as a bare error strands an operator who is plainly signed in.
   */
  test("a PASSWORD_REQUIRED answer re-opens the prompt instead of erroring", async () => {
    const user = userEvent.setup();
    let posts = 0;
    await renderPage([
      ["/auth/confirm-password", () => ok({ confirmed: true })],
      [
        "/api/auth/tokens",
        (_url, init) => {
          if (init?.method !== "POST") return ok(TOKENS);
          posts += 1;
          // The stored hint says "confirmed"; the server disagrees, once.
          return posts === 1
            ? {
                ok: false,
                status: 401,
                json: async () => ({
                  success: false,
                  error: { code: "PASSWORD_REQUIRED" },
                }),
              }
            : ok({ id: "k3", token: NEW_KEY });
        },
      ],
    ]);
    window.sessionStorage.setItem("wa-scheduler-password-confirmed", "1");

    await submitCreateForm(user, "Reporting");

    // Refused once, then the prompt — not an error banner.
    await waitFor(() => expect(posts).toBe(1));
    await confirmPassword(user);

    expect(await screen.findByText(NEW_KEY)).toBeVisible();
    expect(posts).toBe(2);
  });

  test("a rejected create reports the server's reason and keeps the form", async () => {
    const user = userEvent.setup();
    await renderPage([
      ["/auth/confirm-password", () => ok({ confirmed: true })],
      [
        "/api/auth/tokens",
        (_url, init) =>
          init?.method === "POST" ? fail("Token name is required") : ok(TOKENS),
      ],
    ]);

    await submitCreateForm(user, "x");
    await confirmPassword(user);

    expect(await screen.findByText(/token name is required/i)).toBeVisible();
    // No key was minted, so no "save this now" dialog.
    expect(screen.queryByText(NEW_KEY)).not.toBeInTheDocument();
  });
});

describe("regenerating and revoking", () => {
  test("regenerating confirms first, then shows the replacement key", async () => {
    const user = userEvent.setup();
    await renderPage([
      ["/auth/confirm-password", () => ok({ confirmed: true })],
      ["/regenerate", () => ok({ id: "k1", token: NEW_KEY })],
    ]);

    // The card exposes its verbs directly; the table's copy hides them behind
    // a menu. Either is the same handler.
    const row = card("Billing integration");
    await user.click(within(row).getByRole("button", { name: /regenerate/i }));

    // The confirmation dialog first: regenerating breaks every caller using
    // the old key, immediately.
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: /regenerate/i }),
    );
    // Then the password, because a regenerate mints a credential too.
    await confirmPassword(user);

    await waitFor(() => expect(lastCall("/regenerate", "POST")).toBeTruthy());
    expect(await screen.findByText(NEW_KEY)).toBeVisible();
  });

  test("deleting asks first and addresses the key by id", async () => {
    const user = userEvent.setup();
    await renderPage([["/api/auth/tokens/k1", () => ok(null)]]);

    const row = card("Billing integration");
    await user.click(within(row).getByRole("button", { name: /^delete/i }));

    expect(() => lastCall("/api/auth/tokens/k1", "DELETE")).toThrow();

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /delete/i }));

    await waitFor(() =>
      expect(lastCall("/api/auth/tokens/k1", "DELETE")).toBeTruthy(),
    );
  });
});

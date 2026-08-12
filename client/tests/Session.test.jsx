import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

const { api } = mockPageBoundaries();
const Session = (await import("../src/pages/Session.jsx")).default;

/**
 * The WhatsApp connection card, which offers three things that look alike and
 * are not alike at all.
 *
 * "Reconnect" drops the socket and opens a new one keeping the pairing.
 * "Refresh data" re-reads contacts and groups. "Sign out" **unpairs the
 * device**: the operator scans a QR code again, and every scheduled send waits
 * until they do. All three were the same size in the same row, and the
 * destructive one was the only coloured button — so the card's most prominent
 * control was its most expensive one.
 *
 * Sign out is an icon now, which is the risk this file exists for: an
 * icon-only control with no accessible name is invisible to a screen reader
 * and unfindable by anyone not already fluent in the icon. The name and the
 * tooltip are asserted, not assumed.
 */

const CONNECTED = {
  status: "connected",
  phoneNumber: "201005095412",
  name: "Eng. Abdelrhman Diab",
  lastConnected: "2026-08-12T18:49:00.000Z",
};

/** Answer every request the page makes on mount. */
function stubApi(state = CONNECTED, overrides = []) {
  routeApi(api, [
    ...overrides,
    ["/session/status", () => ok({ ...state, sync: undefined })],
    ["/telegram", () => ok({ connected: false, chats: [] })],
    ["/session", () => ok({})],
  ]);
}

async function renderSession(state = CONNECTED, overrides) {
  stubApi(state, overrides);
  const result = renderWithProviders(<Session />);
  await screen.findByRole("heading", { name: /connection status/i });
  return result;
}

beforeEach(() => {
  stubApi();
});

describe("the connection card's controls", () => {
  test("sign out is reachable by name even though it is only an icon", async () => {
    await renderSession();

    const signOut = await screen.findByRole("button", { name: /log ?out/i });
    expect(signOut).toBeInTheDocument();
    // The reason it is safe to show as an icon: the consequence is stated on
    // hover and, more importantly, in the accessible name above.
    expect(signOut.closest("[data-tip]")).toHaveAttribute(
      "data-tip",
      expect.stringMatching(/QR/i),
    );
  });

  test("the two routine actions keep their labels and say what they cost", async () => {
    await renderSession();

    expect(
      screen.getByRole("button", { name: /reconnect/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /refresh data/i }),
    ).toBeInTheDocument();

    // A line under each, because "Reconnect" and "Refresh Data" are two words
    // apiece and an operator should not have to try one to find out which is
    // which.
    expect(screen.getByText(/keeping this account paired/i)).toBeVisible();
    expect(screen.getByText(/nothing is sent/i)).toBeVisible();
  });

  test("signing out asks first", async () => {
    const user = userEvent.setup();
    await renderSession();

    await user.click(screen.getByRole("button", { name: /log ?out/i }));

    // The confirmation is the point: an accidental tap on a small icon must
    // not unpair the account.
    expect(await screen.findByText(/log out of whatsapp/i)).toBeInTheDocument();
    expect(
      api.mock.calls.some(([url]) => String(url).includes("/session/logout")),
    ).toBe(false);
  });

  test("sign out is not offered when nothing is connected", async () => {
    await renderSession({ status: "disconnected" });

    expect(screen.queryByRole("button", { name: /log ?out/i })).toBeNull();
    // Connect takes its place, which is the only useful verb in that state.
    expect(
      await screen.findByRole("button", { name: /^connect$/i }),
    ).toBeInTheDocument();
  });

  test("refresh is refused while disconnected, reconnect is still offered", async () => {
    await renderSession({ status: "disconnected" });

    expect(
      screen.getByRole("button", { name: /refresh data/i }),
    ).toBeDisabled();
    // Reconnect is exactly what a disconnected session needs.
    expect(screen.getByRole("button", { name: /reconnect/i })).toBeEnabled();
  });

  test("reconnect posts to the session command, not to connect", async () => {
    const user = userEvent.setup();
    await renderSession();

    await user.click(screen.getByRole("button", { name: /reconnect/i }));

    await waitFor(() => {
      expect(
        api.mock.calls.some(([url]) =>
          String(url).includes("/session/reconnect"),
        ),
      ).toBe(true);
    });
  });
});

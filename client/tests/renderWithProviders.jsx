import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AppDialogProvider } from "../src/components/AppDialog.jsx";
import { ToastProvider } from "../src/components/Toast.jsx";
import { I18nProvider } from "../src/lib/i18n.jsx";

/**
 * Render a component the way the app renders it.
 *
 * The real `I18nProvider` rather than a stub that returns keys: `t()` is how
 * every visible string reaches the DOM, so a test that stubbed it would be
 * asserting against `"compose.searchContacts"` instead of against what an
 * operator reads — and would keep passing after a catalogue entry was deleted.
 * A real router for the same reason: half these components render a `<Link>`,
 * and a missing router is a crash rather than a difference.
 *
 * `ToastProvider` and `AppDialogProvider` are here because `useToast` and
 * `useAppDialog` *throw* when they are missing, so a component that reports
 * anything to the operator — which is most of them, via `useCopy` — or asks
 * them to confirm a deletion cannot render at all without them. Their absence
 * is not a subtly different render; it is an exception in the middle of one,
 * blamed on the component under test.
 *
 * `PasswordGateProvider` is deliberately **not** here, even though the app
 * mounts it. It imports `lib/api.js`, and a static import in this file would
 * load that module before a test's `jest.unstable_mockModule` call has run —
 * binding the gate to the real `api` while every other component gets the
 * double, which surfaces as a password prompt that submits into the void. A
 * page that needs it wraps its own `ui`, after the mocks (see
 * `ApiAccess.test.jsx`).
 *
 * @param {import("react").ReactElement} ui
 * @param {{route?: string} & import("@testing-library/react").RenderOptions} [options]
 */
function TestProviders({ route = "/", children }) {
  return (
    <I18nProvider>
      <ToastProvider>
        <AppDialogProvider>
          <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
        </AppDialogProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

export function renderWithProviders(ui, { route = "/", ...options } = {}) {
  return render(<TestProviders route={route}>{ui}</TestProviders>, options);
}

/**
 * A `fetch` stub that answers this app's `{success, data}` envelope.
 *
 * Routes are matched as substrings of the URL, in the order given, so a test
 * can say "this endpoint answers this" without rebuilding the whole API.
 *
 * @param {Array<[string, unknown]>} routes `[urlFragment, payload]` pairs
 * @returns {jest.Mock}
 */
export function stubApi(jest, routes) {
  return jest.fn(async (url) => {
    const match = routes.find(([fragment]) => String(url).includes(fragment));
    if (!match) {
      throw new Error(`No stub for ${url}`);
    }
    const [, payload] = match;
    return {
      ok: true,
      status: 200,
      json: async () =>
        payload && typeof payload === "object" && "success" in payload
          ? payload
          : { success: true, data: payload },
    };
  });
}

export default { renderWithProviders, stubApi };

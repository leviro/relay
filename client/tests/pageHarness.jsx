import { jest } from "@jest/globals";

/**
 * What a page test doubles, and — more importantly — what it does not.
 *
 * The rule is one boundary: `lib/api.js`. Everything a page actually *decides*
 * runs for real — which recipient modes exist, what the payload carries, when
 * the send button is disabled, how a validation error surfaces, what resets
 * after a success. Doubling any of that would turn a behavioural test into a
 * restatement of the implementation, and it would keep passing through the
 * decomposition these tests exist to protect.
 *
 * Two things are stubbed that are not network, and both are chrome rather than
 * behaviour:
 *
 * - **`DashboardLayout`** is the sidebar, the header, the notification bell and
 *   a live Socket.IO session. None of it belongs to the page under test, all of
 *   it opens sockets and fires its own requests, and it has its own tests.
 *   Replaced with a passthrough so `{children}` still renders.
 * - **`intl-tel-input`** is a third-party widget that rewrites the DOM around an
 *   `<input>` and reads country data at construction. The page's own contract
 *   with it is narrow — `getNumber()` on submit, `setNumber()` on restore — so
 *   it is replaced by something that honours exactly that, and the phone field
 *   stays a real input the test can type into.
 */

/**
 * Install the page-level module mocks. Call before importing the page.
 *
 * @returns {{api: jest.Mock, apiJson: jest.Mock, telInput: {number: string}, socket: object}}
 */
export function mockPageBoundaries() {
  const api = jest.fn();
  const apiJson = jest.fn();

  jest.unstable_mockModule("../src/lib/api.js", () => ({
    api,
    apiJson,
    // Real, not a stub: the pickers abort the previous request on every
    // keystroke and this is how they tell an abort from a failure. A stub
    // returning `false` would surface every cancelled search as an error
    // banner, which is the bug `useDirectoryPage` exists to avoid.
    isAbortError: (error) =>
      error?.name === "AbortError" || error?.code === "ABORT_ERR",
    default: { api, apiJson },
  }));

  jest.unstable_mockModule("../src/components/DashboardLayout.jsx", () => ({
    default: ({ children }) => children,
  }));

  // The realtime channel, which is a network boundary like `api()` — pages
  // subscribe to worker events on it (validation progress, session updates).
  // Real, it opens a WebSocket to nothing and retries for the length of the
  // run; doubled, a test can push an event and assert what the page does with
  // it, which is the half worth exercising.
  const socketHandlers = new Map();
  const socket = {
    connect: jest.fn(),
    disconnect: jest.fn(),
    on: jest.fn((event, handler) => {
      socketHandlers.set(event, [
        ...(socketHandlers.get(event) ?? []),
        handler,
      ]);
    }),
    off: jest.fn((event, handler) => {
      socketHandlers.set(
        event,
        (socketHandlers.get(event) ?? []).filter((h) => h !== handler),
      );
    }),
    emit: jest.fn(),
    /** Deliver a worker event to whatever the page subscribed with. */
    __emit: (event, payload) => {
      for (const handler of socketHandlers.get(event) ?? []) handler(payload);
    },
  };
  jest.unstable_mockModule("../src/lib/socket.js", () => ({
    default: socket,
    socket,
  }));

  // The widget's whole surface, as this page uses it.
  const telInput = { number: "" };
  jest.unstable_mockModule("intl-tel-input", () => ({
    default: (input) => ({
      getNumber: () => telInput.number || input.value,
      setNumber: (value) => {
        telInput.number = value;
        input.value = value;
      },
      getSelectedCountryData: () => ({ iso2: "eg", dialCode: "20" }),
      setCountry: () => {},
      isValidNumber: () => true,
      destroy: () => {},
    }),
  }));
  jest.unstable_mockModule("intl-tel-input/styles", () => ({}));

  return { api, apiJson, telInput, socket };
}

/**
 * A `Response`-alike, because the pages read `.json()` off what `api()` returns.
 *
 * @param {unknown} body
 * @param {{status?: number, ok?: boolean}} [init]
 */
export function jsonResponse(body, { status = 200, ok = true } = {}) {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

/** The `{success: true, data}` envelope every endpoint answers in. */
export const ok = (data, extra = {}) =>
  jsonResponse({ success: true, data, ...extra });

/** The failure envelope. `error` is what the pages render. */
export const fail = (error, status = 400) =>
  jsonResponse({ success: false, error }, { status, ok: false });

/**
 * Route `api()` calls by URL fragment, in order, so a test says what an
 * endpoint answers without rebuilding the API.
 *
 * @param {jest.Mock} api
 * @param {Array<[string, (url: string, init?: object) => unknown]>} routes
 */
export function routeApi(api, routes) {
  api.mockImplementation(async (url, init) => {
    const match = routes.find(([fragment]) => String(url).includes(fragment));
    if (!match) {
      throw new Error(`No stub for ${init?.method ?? "GET"} ${url}`);
    }
    return match[1](String(url), init);
  });
}

/** Read a `FormData` body into a plain object, with repeats collected. */
export function formDataToObject(body) {
  const out = {};
  for (const [key, value] of body.entries()) {
    if (key in out) {
      out[key] = Array.isArray(out[key])
        ? [...out[key], value]
        : [out[key], value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

export default { mockPageBoundaries, jsonResponse, ok, fail, routeApi };

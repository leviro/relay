import { TextDecoder, TextEncoder } from "node:util";
import { jest } from "@jest/globals";
import "@testing-library/jest-dom/jest-globals";
import { cleanup } from "@testing-library/react";

// jsdom does not provide these and react-router reads them at import time, so
// they have to exist before any component module is loaded.
if (!globalThis.TextEncoder) globalThis.TextEncoder = TextEncoder;
if (!globalThis.TextDecoder) globalThis.TextDecoder = TextDecoder;

/**
 * What every component test can assume.
 *
 * jsdom implements a lot of the DOM and none of the browser. Everything stubbed
 * here is something the SPA calls unconditionally on mount and jsdom does not
 * provide — a missing one is not a subtle difference, it is a `TypeError` that
 * fails the test for a reason unrelated to what it was checking.
 */

// React Testing Library's auto-cleanup only registers itself when it can find
// a global `afterEach`, which under ESM + `--experimental-vm-modules` it
// cannot. Without this, every test renders into the previous test's DOM.
afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

// `<dialog>`: jsdom parses the element and implements none of its methods, and
// this app opens every modal with `showModal()`.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.close = function close(value) {
    this.open = false;
    this.removeAttribute("open");
    if (value !== undefined) this.returnValue = value;
    this.dispatchEvent(new Event("close"));
  };
}

// The toast stack is a `popover`, which jsdom does not implement either.
if (!HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function showPopover() {};
  HTMLElement.prototype.hidePopover = function hidePopover() {};
  HTMLElement.prototype.togglePopover = function togglePopover() {};
}

// `matchMedia` is read by the theme and by the responsive helpers.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
}

// Observers the layout code constructs on mount.
for (const name of ["ResizeObserver", "IntersectionObserver"]) {
  if (!global[name]) {
    global[name] = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    };
  }
}

// `scrollIntoView` — `ScrollTabs` calls it on the active tab on first render.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function scrollIntoView() {};
}

// Object URLs, which jsdom does not implement at all. Every page that previews
// a picked file calls `createObjectURL` the moment the file lands, so without
// this a file-upload test dies inside the change handler with a `TypeError`
// blamed on the component. The counter makes each URL distinct, because code
// that revokes the previous one is checking exactly that.
if (!URL.createObjectURL) {
  let objectUrlCount = 0;
  URL.createObjectURL = () => `blob:jest/${++objectUrlCount}`;
  URL.revokeObjectURL = () => {};
}

// No component test should ever reach the network. A test that needs a
// response mocks `fetch` itself; one that does not gets a loud failure rather
// than a hung promise or a real request.
beforeEach(() => {
  global.fetch = jest.fn(() =>
    Promise.reject(
      new Error(
        "Unmocked fetch in a component test — stub the endpoint this component calls",
      ),
    ),
  );
});

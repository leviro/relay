import {
  interactivePreviewText as clientPreview,
  isInteractiveComplete,
} from "../client/src/lib/interactive.js";
import { interactivePreviewText as serverPreview } from "../src/lib/interactiveMessage.js";

/**
 * The client mirror decides whether "Send now" is enabled. Two failure modes,
 * both bad in different ways: enabling it for a payload the API refuses gives
 * the operator an error after the fact, and disabling it for a payload the API
 * would have accepted is the bug this file exists to prevent recurring — a
 * fully filled-in list menu with the button greyed out and no explanation.
 */

const POLL = {
  name: "Lunch?",
  options: ["Pizza", "Salad"],
  selectableCount: 1,
};
const LIST = {
  body: "Pick a service",
  buttonText: "Open menu",
  footer: "Support",
  sections: [
    { title: "Design", rows: [{ title: "Logo", description: "Brand mark" }] },
  ],
};
const BUTTONS = {
  body: "Your order is ready",
  buttons: [{ type: "reply", text: "On my way" }],
};

describe("completeness", () => {
  test("a filled-in list menu is sendable", () => {
    // The regression: body, button label, footer and rows all present, and the
    // form still refused to send because it was checking for an attachment.
    expect(isInteractiveComplete("list", LIST)).toBe(true);
  });

  test("a list menu is incomplete until body, button label and a row exist", () => {
    expect(isInteractiveComplete("list", { ...LIST, body: "" })).toBe(false);
    expect(isInteractiveComplete("list", { ...LIST, buttonText: "" })).toBe(
      false,
    );
    expect(
      isInteractiveComplete("list", { ...LIST, sections: [{ rows: [] }] }),
    ).toBe(false);
    expect(
      isInteractiveComplete("list", {
        ...LIST,
        sections: [{ rows: [{ title: "  " }] }],
      }),
    ).toBe(false);
  });

  test("a poll needs a question and two distinct options", () => {
    expect(isInteractiveComplete("poll", POLL)).toBe(true);
    expect(isInteractiveComplete("poll", { ...POLL, name: "" })).toBe(false);
    expect(isInteractiveComplete("poll", { ...POLL, options: ["a"] })).toBe(
      false,
    );
    // Duplicates are refused server-side — WhatsApp keys a vote by the option
    // text — so the form must not offer to send them either.
    expect(
      isInteractiveComplete("poll", { ...POLL, options: ["Yes", "Yes"] }),
    ).toBe(false);
  });

  test("a call-to-action button is incomplete without its value", () => {
    const withButton = (button) => ({ ...BUTTONS, buttons: [button] });

    expect(isInteractiveComplete("buttons", BUTTONS)).toBe(true);
    expect(
      isInteractiveComplete("buttons", withButton({ type: "url", text: "Go" })),
    ).toBe(false);
    expect(
      isInteractiveComplete(
        "buttons",
        withButton({ type: "copy", text: "Copy code" }),
      ),
    ).toBe(false);
    expect(
      isInteractiveComplete(
        "buttons",
        withButton({ type: "copy", text: "Copy code", copyCode: "SAVE10" }),
      ),
    ).toBe(true);
  });

  test("a non-http URL button is refused before it can be sent", () => {
    // A javascript: URL in a button is a phishing vector; the server rejects
    // it, so enabling the button here would only produce a late error.
    const withUrl = (url) => ({
      ...BUTTONS,
      buttons: [{ type: "url", text: "Click", url }],
    });
    expect(
      isInteractiveComplete("buttons", withUrl("javascript:alert(1)")),
    ).toBe(false);
    expect(
      isInteractiveComplete("buttons", withUrl("https://example.com")),
    ).toBe(true);
  });

  test("an unknown type is never sendable", () => {
    expect(isInteractiveComplete("carousel", {})).toBe(false);
  });
});

describe("editing a queued interactive message", () => {
  // The queue's edit dialog reuses this to decide whether "Save" is allowed,
  // exactly as compose does — one rule, so an edit cannot put a shape into the
  // queue that the compose form would have refused.
  test("an emptied option blocks the save", () => {
    expect(
      isInteractiveComplete("poll", { ...POLL, options: ["Pizza", ""] }),
    ).toBe(false);
  });

  test("a still-valid edit is allowed", () => {
    expect(
      isInteractiveComplete("poll", { ...POLL, options: ["Pizza", "Sushi"] }),
    ).toBe(true);
  });
});

describe("preview text matches the server", () => {
  // The mockup shows what a client that cannot render native flow receives.
  // If the two renderings drift, the preview is a lie.
  test.each([
    ["poll", POLL],
    ["buttons", BUTTONS],
    ["list", LIST],
  ])("%s", (type, payload) => {
    expect(clientPreview(type, payload)).toBe(serverPreview(type, payload));
  });
});

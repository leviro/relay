import {
  applyMessageVariables,
  hasMessageVariables,
  recipientVariables,
  renderForRecipient,
} from "../src/lib/messageVariables.js";

/**
 * `{{name}}` in an ordinary message.
 *
 * Templates always carried placeholders, but only the spreadsheet-driven bulk
 * send ever filled them in — loading a template into Compose and sending it
 * delivered the literal braces. These are the rules that path now follows.
 */

describe("substituting what the app knows", () => {
  const values = recipientVariables({
    name: "Ahmed Mohamed Ali",
    phone: "201005095412",
    jid: "201005095412@s.whatsapp.net",
  });

  test("the stored name replaces the placeholder", () => {
    expect(applyMessageVariables("Hello, {{name}}!", values)).toBe(
      "Hello, Ahmed Mohamed Ali!",
    );
  });

  test("first_name is the greeting people actually want", () => {
    expect(applyMessageVariables("Hi {{first_name}}", values)).toBe("Hi Ahmed");
  });

  test("spacing and case inside the braces are tolerated", () => {
    // `{{ Name }}` is what people type.
    expect(applyMessageVariables("Hi {{ Name }}", values)).toBe(
      "Hi Ahmed Mohamed Ali",
    );
  });

  test("the same variable twice is replaced twice", () => {
    expect(applyMessageVariables("{{name}} — {{name}}", values)).toBe(
      "Ahmed Mohamed Ali — Ahmed Mohamed Ali",
    );
  });

  test("a variable this app cannot answer is left alone", () => {
    // The spreadsheet path erases unmatched placeholders because the columns
    // define the whole variable set. Compose has no such contract, and quietly
    // deleting text the operator wrote is worse than showing them the typo.
    expect(applyMessageVariables("Save {{discount}} today", values)).toBe(
      "Save {{discount}} today",
    );
  });

  test("an unnamed recipient gets nothing rather than braces", () => {
    const unnamed = recipientVariables({ name: "", phone: "201005095412" });
    expect(applyMessageVariables("Hello{{name}}", unnamed)).toBe("Hello");
  });

  test("empty input stays empty", () => {
    expect(applyMessageVariables("", values)).toBe("");
    expect(applyMessageVariables(null, values)).toBe("");
  });
});

describe("deciding whether a lookup is worth doing", () => {
  test("it sees a placeholder in either body", () => {
    expect(hasMessageVariables("Hello, {{name}}", null)).toBe(true);
    expect(hasMessageVariables(null, "Caption for {{first_name}}")).toBe(true);
  });

  test("it says no for plain text", () => {
    expect(hasMessageVariables("Hello there", "Just a caption")).toBe(false);
  });

  test("asking twice gives the same answer", () => {
    // The matcher used to be a `/g` regex, whose `lastIndex` made `test`
    // alternate true/false for identical input — so every other send skipped
    // substitution entirely.
    const body = "Hello, {{name}}";
    expect(hasMessageVariables(body)).toBe(true);
    expect(hasMessageVariables(body)).toBe(true);
    expect(hasMessageVariables(body)).toBe(true);
  });

  test("a lone brace pair is not a variable", () => {
    expect(hasMessageVariables("use {{ }} for variables")).toBe(false);
  });
});

describe("rendering both bodies for one recipient", () => {
  test("text and caption are rendered together", () => {
    const rendered = renderForRecipient(
      { text: "Hi {{first_name}}", caption: "From {{phone}}" },
      { name: "Ahmed Ali", phone: "201005095412" },
    );
    expect(rendered).toEqual({
      text: "Hi Ahmed",
      caption: "From 201005095412",
    });
  });

  test("a missing body stays missing rather than becoming an empty string", () => {
    // The queue distinguishes "no caption" from "an empty caption".
    expect(renderForRecipient({ text: "hi", caption: null }, {})).toEqual({
      text: "hi",
      caption: null,
    });
  });
});

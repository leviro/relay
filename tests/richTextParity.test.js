import * as client from "../client/src/lib/richText.js";
import * as server from "../src/lib/richText.js";

/**
 * The editor's preview and the message that actually gets sent must agree.
 *
 * `client/src/lib/richText.js` exists so the compose editor can render a
 * preview without a round trip, and `src/lib/richText.js` is what the send
 * paths use. They are two implementations of one set of rules, and the failure
 * mode when they drift is the worst kind: the operator writes something, reads
 * a preview that looks right, sends it, and the recipient gets something else.
 * Nothing errors, and nothing in either file's own tests can notice.
 *
 * So this compares them directly on the same inputs. It is not a test of
 * either module's correctness — `tests/richText.test.js` covers the server's
 * rules — it is a test that there is only one set of rules.
 */

/** Every construct the canonical format supports, plus the awkward cases. */
const CASES = [
  "",
  "plain text with no markup",
  "**bold**",
  "__italic__",
  "~~struck~~",
  "`code`",
  "**bold** and __italic__ and ~~struck~~ and `code`",
  "**bold with __italic__ inside**",
  "__italic with **bold** inside__",
  "leading **bold**",
  "**bold** trailing",
  "```\na code block\n```",
  "```js\nconst x = 1;\n```",
  // Older drafts: a single marker still parses as italic, so nothing written
  // before the `__` decision stops rendering.
  "*legacy italic*",
  "_legacy italic_",
  // Unclosed and malformed markers must not eat the rest of the message.
  "**unclosed",
  "unmatched ** in the middle",
  "~~~triple~~~",
  "a * b * c",
  "100% __sure__",
  // Characters Telegram requires escaping for, in and out of markup.
  "a_b_c",
  "cost is $5 (approx.)",
  "**bold with . and ! and -**",
  "[not a link](https://example.com)",
  "line one\nline two",
  "emoji 🎉 and **bold 🎉**",
  "عربي **غامق** ونص",
  "\\**already escaped**",
];

describe("the editor and the sender parse the same thing", () => {
  test.each(CASES)("parseRichText agrees on %j", (input) => {
    expect(client.parseRichText(input)).toEqual(server.parseRichText(input));
  });
});

describe("the editor and the sender render the same thing", () => {
  test.each(CASES)("toWhatsApp agrees on %j", (input) => {
    expect(client.toWhatsApp(input)).toBe(server.toWhatsApp(input));
  });

  test.each(CASES)("toTelegram agrees on %j", (input) => {
    // Telegram is the one that needs escaping, so a divergence here is a
    // message that arrives with stray backslashes or one that Telegram
    // rejects outright with a parse error.
    expect(client.toTelegram(input)).toBe(server.toTelegram(input));
  });

  test.each(CASES)("toPlainText agrees on %j", (input) => {
    expect(client.toPlainText(input)).toBe(server.toPlainText(input));
  });
});

describe("the editor's own toolbar", () => {
  test("italic is written as `__`, never as a single marker", () => {
    // With `**bold**` in the same syntax a one-character italic marker makes
    // the toggle ambiguous: wrapping bold text produces `***x***`, and
    // un-toggling strips one `*` off each bold marker.
    expect(client.MARKERS.italic).toMatchObject({
      prefix: "__",
      suffix: "__",
    });
    expect(client.MARKERS.bold).toMatchObject({ prefix: "**", suffix: "**" });
  });

  test("applying italic to a selection wraps it in the canonical marker", () => {
    const value = "make this italic";
    const start = value.indexOf("this");
    const end = start + "this".length;
    const result = client.applyMarker(value, start, end, "italic");

    expect(result.value).toBe("make __this__ italic");
    // And the server reads it back as italic, which is the whole point.
    expect(server.parseRichText(result.value)).toContainEqual({
      type: "italic",
      children: [{ type: "text", value: "this" }],
    });
  });

  test("applying the same marker twice returns the original text", () => {
    const value = "toggle me";
    const once = client.applyMarker(value, 0, value.length, "bold");
    const twice = client.applyMarker(
      once.value,
      once.selectionStart,
      once.selectionEnd,
      "bold",
    );
    expect(twice.value).toBe(value);
  });
});

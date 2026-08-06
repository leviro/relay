import { toEntitySpans } from "../src/lib/richText.js";

/**
 * Emoji need no platform handling — they are ordinary UTF-8 on both sides —
 * with one exception that would be invisible if it broke: Telegram's MTProto
 * entity offsets are UTF-16 code units, which is what a JavaScript string
 * index already is. Count code *points* instead and every formatting span
 * after an emoji shifts, silently, only for messages that contain one.
 *
 * The picker itself is `emoji-picker-element`, whose data and behaviour are
 * its own project's to test; what belongs here is the seam where an emoji
 * meets this app's send paths.
 */

describe("emoji survive the send paths", () => {
  test("Telegram entity offsets stay correct across a surrogate pair", () => {
    const { text, spans } = toEntitySpans("\u{1F44D} **bold**");
    expect(text).toBe("\u{1F44D} bold");
    expect(spans).toHaveLength(1);
    expect(text.slice(spans[0].offset, spans[0].offset + spans[0].length)).toBe(
      "bold",
    );
  });

  test("an emoji inside formatting is preserved", () => {
    const { text, spans } = toEntitySpans("**hi \u{1F389}**");
    expect(text).toBe("hi \u{1F389}");
    expect(text.slice(spans[0].offset, spans[0].offset + spans[0].length)).toBe(
      "hi \u{1F389}",
    );
  });

  test("a ZWJ sequence counts as its full length, not as one character", () => {
    // A family or a profession is several codepoints joined by U+200D. The
    // picker can now insert them, so a span after one has to clear all of it.
    const { text, spans } = toEntitySpans("\u{1F468}\u200D\u{1F4BB} **x**");
    expect(text.slice(spans[0].offset, spans[0].offset + spans[0].length)).toBe(
      "x",
    );
  });

  test("a skin-tone modifier does not shift the span either", () => {
    const { text, spans } = toEntitySpans("\u{1F44D}\u{1F3FD} **x**");
    expect(text.slice(spans[0].offset, spans[0].offset + spans[0].length)).toBe(
      "x",
    );
  });
});

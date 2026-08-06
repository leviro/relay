import { EMOJI_INDEX, searchEmoji } from "../client/src/lib/emojiData.js";
import { toEntitySpans } from "../src/lib/richText.js";

describe("emoji dataset", () => {
  test("every entry parses into a character and searchable terms", () => {
    for (const entry of EMOJI_INDEX) {
      expect(entry.char.length).toBeGreaterThan(0);
      expect(entry.char).not.toContain(" ");
    }
    expect(EMOJI_INDEX.length).toBeGreaterThan(300);
  });

  test("no duplicate characters within a group", () => {
    const seen = new Map();
    for (const entry of EMOJI_INDEX) {
      const key = `${entry.group}:${entry.char}`;
      expect(seen.has(key)).toBe(false);
      seen.set(key, true);
    }
  });

  test("search requires every word to match", () => {
    expect(searchEmoji("thumbs up").map((e) => e.char)).toContain("\u{1F44D}");
    expect(searchEmoji("zzzz")).toEqual([]);
    expect(searchEmoji("")).toEqual([]);
  });
});

describe("emoji survive the send paths", () => {
  test("Telegram entity offsets stay correct across a surrogate pair", () => {
    // Offsets are UTF-16 code units and an emoji is two of them; counting code
    // points instead would shift every span after the emoji by one.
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
});

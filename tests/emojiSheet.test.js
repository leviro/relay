import fs from "node:fs";
import path from "node:path";
import { spriteStyle, unifiedKey } from "../client/src/lib/emojiSheet.js";

/**
 * Sprite lookup against the artwork that is actually committed.
 *
 * The failure mode this guards is quiet: a key computed one way in the build
 * script and another way in the client produces no error, just an emoji that
 * falls back to the system font. So these read the real packed map rather than
 * a fixture — a drift between the two would show up here and nowhere else.
 */

const SHEET_DIR = path.join(process.cwd(), "public/emoji/sheets");
const applePath = path.join(SHEET_DIR, "apple.json");
const hasApple = fs.existsSync(applePath);

describe("unifiedKey", () => {
  test("uppercases the codepoints", () => {
    expect(unifiedKey("\u{1F600}")).toBe("1F600");
  });

  test("drops the variation selector both datasets disagree about", () => {
    // ❤️ is U+2764 U+FE0F in emoji-mart's data and plain U+2764 in
    // emoji-datasource's `unified`. Dropping FE0F is what makes them meet.
    expect(unifiedKey("❤️")).toBe("2764");
    expect(unifiedKey("❤")).toBe("2764");
  });

  test("joins a multi-codepoint sequence with dashes", () => {
    // A flag is two regional indicators, and a family is several people
    // joined by zero-width joiners; both have to survive intact.
    expect(unifiedKey("\u{1F1EA}\u{1F1EC}")).toBe("1F1EA-1F1EC");
    expect(unifiedKey("\u{1F468}‍\u{1F4BB}")).toBe("1F468-200D-1F4BB");
  });
});

describe("spriteStyle", () => {
  const sheet = { cols: 62, rows: 62, url: "blob:x", map: { "1F600": [0, 0] } };

  test("the first cell sits at the origin", () => {
    expect(spriteStyle(sheet, "\u{1F600}")).toMatchObject({
      backgroundPosition: "0% 0%",
      backgroundSize: "6200% 6200%",
    });
  });

  test("the last cell sits at the far corner", () => {
    const corner = { ...sheet, map: { "1F600": [61, 61] } };
    expect(spriteStyle(corner, "\u{1F600}")).toMatchObject({
      backgroundPosition: "100% 100%",
    });
  });

  test("an interior cell interpolates across cols - 1 steps", () => {
    // Not `x / cols`: with the background scaled so one cell fills the
    // element, the positions run between the first and last cell, which is
    // one fewer step than there are cells.
    const middle = { ...sheet, map: { "1F600": [31, 0] } };
    expect(spriteStyle(middle, "\u{1F600}").backgroundPosition).toBe(
      `${(31 / 61) * 100}% 0%`,
    );
  });

  test("an emoji the sheet does not cover falls back", () => {
    // Null means "draw the character", which is what keeps a partial set
    // usable instead of showing a blank cell.
    expect(spriteStyle(sheet, "\u{1F92F}")).toBeNull();
    expect(spriteStyle(null, "\u{1F600}")).toBeNull();
  });
});

// Skipped rather than failed where the artwork was never packed: it is an
// optional asset, and a fresh clone that has not run the build still passes.
const describeIfPacked = hasApple ? describe : describe.skip;

describeIfPacked("the packed Apple sheet", () => {
  const sheet = JSON.parse(fs.readFileSync(applePath, "utf8"));

  test("covers the emoji the built-in set offers", async () => {
    const { EMOJI_INDEX } = await import("../client/src/lib/emojiData.js");
    const missing = EMOJI_INDEX.filter(
      (entry) => !sheet.map[unifiedKey(entry.char)],
    ).map((entry) => entry.char);

    // A handful of newer additions may legitimately be absent from an older
    // artwork release; a wholesale miss means the keys stopped matching.
    expect(missing.length).toBeLessThan(EMOJI_INDEX.length * 0.05);
  });

  test("the grid matches the geometry the sprite maths assumes", () => {
    expect(sheet.cols).toBeGreaterThan(1);
    expect(sheet.rows).toBeGreaterThan(1);
    for (const [x, y] of Object.values(sheet.map)) {
      expect(x).toBeLessThan(sheet.cols);
      expect(y).toBeLessThan(sheet.rows);
    }
  });
});

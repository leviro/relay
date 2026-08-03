import {
  fromWhatsApp,
  parseRichText,
  renderFor,
  renderPreview,
  toPlainText,
  toTelegram,
  toWhatsApp,
} from "../src/lib/richText.js";

describe("canonical parsing", () => {
  test("recognises each supported style", () => {
    expect(parseRichText("**b**")).toEqual([
      { type: "bold", children: [{ type: "text", value: "b" }] },
    ]);
    expect(parseRichText("*i*")).toEqual([
      { type: "italic", children: [{ type: "text", value: "i" }] },
    ]);
    expect(parseRichText("_i_")).toEqual([
      { type: "italic", children: [{ type: "text", value: "i" }] },
    ]);
    expect(parseRichText("~~s~~")).toEqual([
      { type: "strike", children: [{ type: "text", value: "s" }] },
    ]);
    expect(parseRichText("`c`")).toEqual([{ type: "code", value: "c" }]);
  });

  test("bold is matched before italic so ** is never read as two *", () => {
    expect(toPlainText("**bold**")).toBe("bold");
    expect(toWhatsApp("**bold**")).toBe("*bold*");
  });

  test("nests styles", () => {
    expect(toWhatsApp("**bold with _italic_ inside**")).toBe(
      "*bold with _italic_ inside*",
    );
  });

  test("leaves unclosed markers as literal text", () => {
    expect(toPlainText("2 * 3 = 6")).toBe("2 * 3 = 6");
    expect(toWhatsApp("unclosed **bold")).toBe("unclosed **bold");
  });

  test("does not reformat inside code spans", () => {
    expect(toPlainText("`**not bold**`")).toBe("**not bold**");
    expect(toWhatsApp("`**not bold**`")).toBe("```**not bold**```");
  });
});

describe("WhatsApp rendering", () => {
  test("uses WhatsApp's single-marker syntax", () => {
    expect(toWhatsApp("**b** *i* ~~s~~")).toBe("*b* _i_ ~s~");
  });

  test("never escapes — WhatsApp shows backslashes literally", () => {
    const text = "Order #42 (50% off!) — see a.b.c";
    expect(toWhatsApp(text)).toBe(text);
    expect(toWhatsApp(text)).not.toContain("\\");
  });
});

describe("Telegram rendering", () => {
  test("uses MarkdownV2 markers", () => {
    expect(toTelegram("**b**")).toBe("*b*");
    expect(toTelegram("*i*")).toBe("_i_");
    expect(toTelegram("~~s~~")).toBe("~s~");
    expect(toTelegram("`c`")).toBe("`c`");
  });

  test("escapes every character MarkdownV2 reserves", () => {
    // Unescaped, this payload makes the Telegram API reject the request.
    expect(toTelegram("Order #42 (50% off!) - see a.b.c")).toBe(
      "Order \\#42 \\(50% off\\!\\) \\- see a\\.b\\.c",
    );
  });

  test("escapes reserved characters inside styled runs too", () => {
    expect(toTelegram("**50% off!**")).toBe("*50% off\\!*");
  });

  test("does not escape markdown characters inside a code span", () => {
    expect(toTelegram("`a.b-c`")).toBe("`a.b-c`");
  });
});

describe("platform selection", () => {
  test("the same draft renders differently per platform", () => {
    const draft = "**Hi _there_!** ~~old price~~";
    expect(renderFor(draft, "whatsapp")).toBe("*Hi _there_!* ~old price~");
    expect(renderFor(draft, "telegram")).toBe("*Hi _there_\\!* ~old price~");
  });

  test("preview returns every rendering at once", () => {
    const preview = renderPreview("**hi!**");
    expect(preview.whatsapp).toBe("*hi!*");
    expect(preview.telegram).toBe("*hi\\!*");
    expect(preview.plain).toBe("hi!");
    expect(preview.canonical).toBe("**hi!**");
  });
});

describe("importing WhatsApp-authored text", () => {
  test("converts WhatsApp markers to the canonical form", () => {
    expect(fromWhatsApp("*bold* and ~strike~")).toBe(
      "**bold** and ~~strike~~",
    );
  });

  test("round-trips back to the same WhatsApp text", () => {
    const original = "*bold* and ~strike~ and ```code```";
    expect(toWhatsApp(fromWhatsApp(original))).toBe(original);
  });

  test("leaves code span contents untouched", () => {
    expect(fromWhatsApp("```*not bold*```")).toBe("`*not bold*`");
  });
});

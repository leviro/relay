import {
  fromWhatsApp,
  parseRichText,
  renderFor,
  renderPreview,
  toEntitySpans,
  toPlainText,
  toTelegram,
  toWhatsApp,
} from "../src/lib/richText.js";

describe("canonical parsing", () => {
  test("recognises each supported style", () => {
    expect(parseRichText("**b**")).toEqual([
      { type: "bold", children: [{ type: "text", value: "b" }] },
    ]);
    expect(parseRichText("__i__")).toEqual([
      { type: "italic", children: [{ type: "text", value: "i" }] },
    ]);
    expect(parseRichText("~~s~~")).toEqual([
      { type: "strike", children: [{ type: "text", value: "s" }] },
    ]);
    expect(parseRichText("`c`")).toEqual([{ type: "code", value: "c" }]);
  });

  test("still parses the legacy single-marker italics", () => {
    expect(parseRichText("*i*")).toEqual([
      { type: "italic", children: [{ type: "text", value: "i" }] },
    ]);
    expect(parseRichText("_i_")).toEqual([
      { type: "italic", children: [{ type: "text", value: "i" }] },
    ]);
  });

  test("bold is matched before italic so ** is never read as two *", () => {
    expect(toPlainText("**bold**")).toBe("bold");
    expect(toWhatsApp("**bold**")).toBe("*bold*");
  });

  test("__ is italic, not two separate _ runs", () => {
    expect(toWhatsApp("__italic__")).toBe("_italic_");
    expect(toPlainText("__italic__")).toBe("italic");
  });

  test("nests styles", () => {
    expect(toWhatsApp("**bold with __italic__ inside**")).toBe(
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

describe("fenced code blocks", () => {
  const block = '```js\nconsole.log("xss");\n```';

  test("captures the language tag separately from the code", () => {
    expect(parseRichText(block)).toEqual([
      {
        type: "codeBlock",
        language: "js",
        value: 'console.log("xss");',
      },
    ]);
  });

  test("a fence with no language still parses", () => {
    expect(parseRichText("```\nplain\n```")).toEqual([
      { type: "codeBlock", language: "", value: "plain" },
    ]);
  });

  test("```code``` on one line stays inline monospace, not a block", () => {
    expect(parseRichText("```mono```")).toEqual([
      { type: "code", value: "mono" },
    ]);
  });

  test("Telegram keeps the language on the fence line", () => {
    expect(toTelegram(block)).toBe('```js\nconsole.log("xss");\n```');
  });

  test("Telegram escapes backticks and backslashes inside the block only", () => {
    expect(toTelegram("```\na.b `x` c\n```")).toBe("```\na.b \\`x\\` c\n```");
  });

  test("WhatsApp drops the language — it has no such syntax", () => {
    expect(toWhatsApp(block)).toBe('```\nconsole.log("xss");\n```');
  });

  test("markers inside a block stay literal", () => {
    expect(toPlainText("```\n**not bold**\n```")).toBe("**not bold**");
  });
});

describe("WhatsApp rendering", () => {
  test("uses WhatsApp's single-marker syntax", () => {
    expect(toWhatsApp("**b** __i__ ~~s~~")).toBe("*b* _i_ ~s~");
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
    expect(toTelegram("__i__")).toBe("_i_");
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

describe("MTProto entity spans", () => {
  test("offsets address the plain text, markers removed", () => {
    const { text, spans } = toEntitySpans("hi **there** you");
    expect(text).toBe("hi there you");
    expect(spans).toEqual([{ type: "bold", offset: 3, length: 5 }]);
  });

  test("a code block carries its language through", () => {
    const { spans } = toEntitySpans("```py\nx = 1\n```");
    expect(spans).toEqual([
      { type: "codeBlock", offset: 0, length: 5, language: "py" },
    ]);
  });
});

describe("platform selection", () => {
  test("the same draft renders differently per platform", () => {
    const draft = "**Hi __there__!** ~~old price~~";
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
    expect(fromWhatsApp("*bold* and ~strike~ and _italic_")).toBe(
      "**bold** and ~~strike~~ and __italic__",
    );
  });

  test("round-trips back to the same WhatsApp text", () => {
    const original = "*bold* and ~strike~ and _italic_ and ```code```";
    expect(toWhatsApp(fromWhatsApp(original))).toBe(original);
  });

  test("leaves code span contents untouched", () => {
    expect(fromWhatsApp("```*not bold*```")).toBe("`*not bold*`");
  });
});

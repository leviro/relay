import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  escapeHtml,
  renderDocumentPage,
  renderMarkdown,
} from "../src/lib/markdownPage.js";

/**
 * This renderer produces a page served publicly and unauthenticated. Its source
 * is a repository file rather than user input today, but "the input is trusted"
 * is exactly the assumption that stops being true when someone adds a doc
 * generated from data — so the escaping is asserted, not assumed.
 */

describe("escaping", () => {
  test("markup in the source becomes text, never elements", () => {
    const html = renderMarkdown("A <script>alert(1)</script> tag");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  test("markup inside a fenced block is escaped too", () => {
    const html = renderMarkdown("```html\n<img onerror=alert(1)>\n```");
    expect(html).toContain("&lt;img onerror=alert(1)&gt;");
    expect(html).not.toContain("<img");
  });

  test("markup inside a table cell is escaped", () => {
    const html = renderMarkdown("| A | B |\n| --- | --- |\n| <b>x</b> | y |");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  test("escapeHtml covers every character that can break out", () => {
    expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });
});

describe("links", () => {
  test("http, https, anchors and relative paths become anchors", () => {
    expect(renderMarkdown("[a](https://example.com)")).toContain(
      '<a href="https://example.com">a</a>',
    );
    expect(renderMarkdown("[b](#section)")).toContain(
      '<a href="#section">b</a>',
    );
    expect(renderMarkdown("[c](file.json)")).toContain(
      '<a href="file.json">c</a>',
    );
  });

  test("a javascript: or data: URL never becomes clickable", () => {
    // The one place markup is built from document text rather than from a
    // recognized construct, so it is the one place an unsafe value could slip
    // into an attribute.
    for (const href of [
      "javascript:alert(1)",
      "data:text/html,<b>",
      "vbscript:x",
    ]) {
      const html = renderMarkdown(`[click](${href})`);
      expect(html).not.toContain("<a ");
    }
  });
});

describe("constructs", () => {
  test("headings carry a slug id so the table of contents works", () => {
    expect(renderMarkdown("## IP allowlisting")).toBe(
      '<h2 id="ip-allowlisting">IP allowlisting</h2>',
    );
  });

  test("a code span is not reinterpreted as bold or a link", () => {
    // `**` inside backticks is literal. Without stashing code spans first, the
    // signing example in the docs renders half its own syntax as markup.
    const html = renderMarkdown("Use `a**b**c` here");
    expect(html).toContain("<code>a**b**c</code>");
    expect(html).not.toContain("<strong>");
  });

  test("a double-backtick span can hold a backtick", () => {
    const html = renderMarkdown("Sign ``a`b`` now");
    expect(html).toContain("<code>a`b</code>");
  });

  test("a table renders inside a horizontal scroll container", () => {
    // Wide tables are the one thing that makes a docs page scroll sideways.
    const html = renderMarkdown("| A | B |\n| --- | --- |\n| 1 | 2 |");
    expect(html).toContain('<div class="table-scroll">');
    expect(html).toContain("<th>A</th>");
    expect(html).toContain("<td>1</td>");
  });

  test("wrapped source lines join into one paragraph", () => {
    expect(renderMarkdown("one\ntwo\n\nthree")).toBe(
      "<p>one two</p>\n<p>three</p>",
    );
  });

  test("a list closes before the next heading", () => {
    const html = renderMarkdown("- a\n- b\n\n## Next");
    expect(html).toContain("</ul>");
    expect(html.indexOf("</ul>")).toBeLessThan(html.indexOf("<h2"));
  });
});

describe("the real API reference", () => {
  let html;

  beforeAll(async () => {
    const markdown = await readFile(
      path.join(process.cwd(), "docs", "API.md"),
      "utf8",
    );
    html = renderDocumentPage(
      "Leviro Relay API Reference",
      renderMarkdown(markdown),
    );
  });

  test("renders without leaking the internal placeholder", () => {
    // The code-span placeholder is a Private Use Area sentinel; one escaping
    // the reinstate pass would render as an invisible glyph in the page.
    expect(html).not.toContain("\uE000");
  });

  test("is self-contained — no external script, style or font", () => {
    // The page has to work behind a strict CSP, and reading the docs must not
    // send a request to a third party.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link[^>]+href=["']http/i);
    expect(html).not.toMatch(/@import/i);
  });

  test("keeps the endpoints and their tables", () => {
    expect(html).toContain('id="messages"');
    expect(html).toContain('id="webhooks"');
    expect(html).toContain('id="campaigns"');
    expect(html.split("<table>").length - 1).toBeGreaterThan(3);
  });
});

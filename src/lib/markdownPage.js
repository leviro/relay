/**
 * Render the API reference as a standalone HTML page.
 *
 * Deliberately not a general markdown library. This handles exactly the
 * constructs `docs/API.md` uses — headings, paragraphs, fenced and inline code,
 * tables, lists, links, bold — and treats anything else as text. A dependency
 * for one page that the repo already builds its own tar archives and rich text
 * for would be a poor trade, and a general renderer would bring a much larger
 * surface to get HTML-escaping wrong on.
 *
 * **Escaping is the whole security story here.** The source is a repository
 * file rather than user input, but this page is served publicly and
 * unauthenticated, so it escapes on *output* unconditionally: every character
 * that reaches the HTML is escaped first, and markup is re-introduced only from
 * the parser's own recognized constructs, never from the document's text. The
 * one exception is a link's `href`, which is checked against an http/https/#
 * allowlist so a `javascript:` URL in the source cannot become a live one.
 */

const ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/**
 * Only these schemes become an anchor. Anything else renders as plain text, so
 * a `javascript:` or `data:` URL cannot be clicked.
 *
 * @param {string} href
 * @returns {boolean}
 */
function isSafeHref(href) {
  return /^(https?:\/\/|#|\/|[\w.-]+\.(md|json)([#?].*)?$)/i.test(href);
}

/**
 * Marks an extracted code span while the other inline rules run.
 *
 * A Private Use Area character, not a control character: nothing in a document
 * produces one, and unlike NUL it does not trip the lint rule that (rightly)
 * treats control characters in a regex as a mistake. Any that somehow appear in
 * the source are stripped before parsing, so a document cannot forge a
 * placeholder.
 */
const SENTINEL = "\uE000";

/**
 * Inline constructs, applied to already-escaped text.
 *
 * Order matters: code spans are extracted first and reinstated last, so a
 * backtick span containing `**` or a URL is left alone. Without that, the
 * signing example in the docs would render half of its own syntax as bold.
 *
 * @param {string} text raw (unescaped) markdown
 * @returns {string} HTML
 */
function renderInline(text) {
  const codeSpans = [];
  const stash = (code) => {
    codeSpans.push(code);
    // A placeholder no markdown construct can produce, so nothing rewrites it.
    return `${SENTINEL}CODE${codeSpans.length - 1}${SENTINEL}`;
  };
  // Double-backtick spans first: they exist precisely to hold a backtick, and
  // the single-backtick pattern would split one down the middle.
  const withoutCode = String(text)
    .replaceAll(SENTINEL, "")
    .replace(/``(.+?)``/g, (_match, code) => stash(code.trim()))
    .replace(/`([^`]+)`/g, (_match, code) => stash(code));

  let html = escapeHtml(withoutCode)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");

  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, href) =>
    isSafeHref(href) ? `<a href="${href}">${label}</a>` : match,
  );

  return html.replace(
    new RegExp(`${SENTINEL}CODE(\\d+)${SENTINEL}`, "g"),
    (_match, index) => `<code>${escapeHtml(codeSpans[Number(index)])}</code>`,
  );
}

/**
 * A GitHub-style anchor id, so the table of contents in the document links to
 * the right places.
 *
 * @param {string} heading
 * @returns {string}
 */
function slugify(heading) {
  return heading
    .toLowerCase()
    .replace(/`/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function renderTableRow(line, cell) {
  const cells = line
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((value) => value.trim());
  return `<tr>${cells.map((value) => `<${cell}>${renderInline(value)}</${cell}>`).join("")}</tr>`;
}

/**
 * @param {string} markdown
 * @returns {string} the document body as HTML
 */
export function renderMarkdown(markdown) {
  const lines = String(markdown ?? "").split(/\r?\n/);
  const out = [];
  let index = 0;

  const closeList = (open) => {
    if (open) out.push("</ul>");
    return false;
  };
  let listOpen = false;

  while (index < lines.length) {
    const line = lines[index];

    // Fenced code. Consumed whole so nothing inside is interpreted.
    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      listOpen = closeList(listOpen);
      const body = [];
      index++;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) {
        body.push(lines[index]);
        index++;
      }
      index++;
      const language = fence[1]
        ? ` class="language-${escapeHtml(fence[1])}"`
        : "";
      out.push(
        `<pre><code${language}>${escapeHtml(body.join("\n"))}</code></pre>`,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      listOpen = closeList(listOpen);
      const level = heading[1].length;
      const id = slugify(heading[2]);
      out.push(
        `<h${level} id="${escapeHtml(id)}">${renderInline(heading[2])}</h${level}>`,
      );
      index++;
      continue;
    }

    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      listOpen = closeList(listOpen);
      out.push("<hr>");
      index++;
      continue;
    }

    // A table is a header row, a separator row, then body rows.
    if (
      line.startsWith("|") &&
      /^\|[\s:|-]+\|\s*$/.test(lines[index + 1] || "")
    ) {
      listOpen = closeList(listOpen);
      const head = renderTableRow(line, "th");
      index += 2;
      const body = [];
      while (index < lines.length && lines[index].startsWith("|")) {
        body.push(renderTableRow(lines[index], "td"));
        index++;
      }
      out.push(
        `<div class="table-scroll"><table><thead>${head}</thead><tbody>${body.join("")}</tbody></table></div>`,
      );
      continue;
    }

    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      if (!listOpen) {
        out.push("<ul>");
        listOpen = true;
      }
      out.push(`<li>${renderInline(bullet[1])}</li>`);
      index++;
      continue;
    }

    if (!line.trim()) {
      listOpen = closeList(listOpen);
      index++;
      continue;
    }

    // Everything else is a paragraph, joined until a blank line so a wrapped
    // sentence in the source is one paragraph in the output.
    const paragraph = [line];
    index++;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,6}\s|```|\||\s*[-*]\s|-{3,}$)/.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index++;
    }
    out.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
  }

  closeList(listOpen);
  return out.join("\n");
}

/**
 * The page shell. Self-contained — no external stylesheet, font or script — so
 * it works behind a strict Content-Security-Policy and offline, and so reading
 * the docs never sends a request to a third party.
 *
 * @param {string} title
 * @param {string} bodyHtml
 * @returns {string}
 */
export function renderDocumentPage(title, bodyHtml) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root {
  color-scheme: light dark;
  --bg: #ffffff; --fg: #1f2430; --muted: #5b6474;
  --border: #e2e6ee; --code-bg: #f5f7fa; --accent: #128c7e;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #12161d; --fg: #e6e9ef; --muted: #98a2b3;
    --border: #262c37; --code-bg: #1a1f28; --accent: #25d366;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; padding: 2rem 1.25rem 6rem;
  background: var(--bg); color: var(--fg);
  font: 16px/1.65 system-ui, -apple-system, "Segoe UI", sans-serif;
}
main { max-width: 52rem; margin: 0 auto; }
h1, h2, h3, h4 { line-height: 1.25; margin: 2.25rem 0 .75rem; scroll-margin-top: 1rem; }
h1 { font-size: 2rem; margin-top: 0; }
h2 { font-size: 1.5rem; padding-top: .75rem; border-top: 1px solid var(--border); }
h3 { font-size: 1.15rem; }
p, li { color: var(--fg); }
a { color: var(--accent); }
code {
  background: var(--code-bg); border: 1px solid var(--border);
  border-radius: .3rem; padding: .1rem .3rem;
  font: .875em/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
}
pre {
  background: var(--code-bg); border: 1px solid var(--border);
  border-radius: .5rem; padding: 1rem; overflow-x: auto;
}
pre code { background: none; border: 0; padding: 0; font-size: .85rem; }
.table-scroll { overflow-x: auto; margin: 1rem 0; }
table { border-collapse: collapse; width: 100%; font-size: .925rem; }
th, td { border: 1px solid var(--border); padding: .5rem .65rem; text-align: start; vertical-align: top; }
th { background: var(--code-bg); }
hr { border: 0; border-top: 1px solid var(--border); margin: 2.5rem 0; }
ul { padding-inline-start: 1.35rem; }
li { margin: .35rem 0; }
</style>
</head>
<body><main>${bodyHtml}</main></body>
</html>`;
}

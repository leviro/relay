/**
 * Client-side mirror of src/lib/richText.js.
 *
 * The editor previews what each platform will receive without a round trip, so
 * the rendering rules live on both sides. The server remains authoritative —
 * it renders again at send time — but a preview that needs a network request
 * per keystroke is not a preview.
 *
 * Canonical syntax (what the user types, and what is stored):
 *
 *   **bold**   __italic__   ~~strike~~   `code`   ```js … ```
 *
 * `*italic*` and `_italic_` still parse as italic for drafts written before
 * `__italic__` became canonical, but the toolbar only ever writes `__`.
 */

const TOKEN_PATTERNS = [
  {
    type: "codeBlock",
    regex: /^```([A-Za-z0-9_+#.-]*)[ \t]*\r?\n([\s\S]*?)```/,
    build: (match) => ({
      type: "codeBlock",
      language: match[1] || "",
      value: stripTrailingNewline(match[2]),
    }),
  },
  // ```code``` on a single line is WhatsApp's own monospace syntax, not a
  // fenced block — parsed as inline code so an imported WhatsApp template
  // round-trips back to the text it came from.
  { type: "code", regex: /^```([\s\S]*?)```/ },
  { type: "code", regex: /^`([^`\n]+)`/ },
  { type: "bold", regex: /^\*\*([\s\S]+?)\*\*/ },
  { type: "strike", regex: /^~~([\s\S]+?)~~/ },
  { type: "italic", regex: /^__([\s\S]+?)__/ },
  { type: "italic", regex: /^\*([^*\n]+?)\*/ },
  { type: "italic", regex: /^_([^_\n]+?)_/ },
];

const MARKER_START = new Set(["`", "*", "~", "_"]);

const LITERAL_TYPES = new Set(["code", "codeBlock"]);

/**
 * @param {string} value
 * @returns {string}
 */
function stripTrailingNewline(value) {
  return String(value ?? "").replace(/\r?\n$/, "");
}

/**
 * @param {string} input
 * @returns {{type: string, value?: string, language?: string, children?: any[]}[]}
 */
export function parseRichText(input) {
  const source = String(input ?? "");
  const nodes = [];
  let text = "";
  let index = 0;

  const flushText = () => {
    if (text) {
      nodes.push({ type: "text", value: text });
      text = "";
    }
  };

  while (index < source.length) {
    if (!MARKER_START.has(source[index])) {
      text += source[index];
      index += 1;
      continue;
    }

    const rest = source.slice(index);
    let matched = false;

    for (const { type, regex, build } of TOKEN_PATTERNS) {
      const match = regex.exec(rest);
      if (!match) continue;
      flushText();
      if (build) {
        nodes.push(build(match));
      } else {
        nodes.push(
          LITERAL_TYPES.has(type)
            ? { type, value: match[1] }
            : { type, children: parseRichText(match[1]) },
        );
      }
      index += match[0].length;
      matched = true;
      break;
    }

    if (!matched) {
      text += source[index];
      index += 1;
    }
  }

  flushText();
  return nodes;
}

/**
 * @param {string} input
 * @returns {string} WhatsApp's single-marker syntax, unescaped
 */
export function toWhatsApp(input) {
  const render = (nodes) =>
    nodes
      .map((node) => {
        switch (node.type) {
          case "text":
            return node.value ?? "";
          case "bold":
            return `*${render(node.children ?? [])}*`;
          case "italic":
            return `_${render(node.children ?? [])}_`;
          case "strike":
            return `~${render(node.children ?? [])}~`;
          case "code":
            return `\`\`\`${node.value ?? ""}\`\`\``;
          case "codeBlock":
            return `\`\`\`\n${node.value ?? ""}\n\`\`\``;
          default:
            return "";
        }
      })
      .join("");
  return render(parseRichText(input));
}

const TELEGRAM_ESCAPE = /[_*[\]()~`>#+\-=|{}.!\\]/g;
const TELEGRAM_CODE_ESCAPE = /[`\\]/g;

/**
 * @param {string} input
 * @returns {string} Telegram MarkdownV2, with the escaping the API requires
 */
export function toTelegram(input) {
  const escapeText = (value) =>
    String(value ?? "").replace(TELEGRAM_ESCAPE, (char) => `\\${char}`);
  const escapeCode = (value) =>
    String(value ?? "").replace(TELEGRAM_CODE_ESCAPE, (char) => `\\${char}`);

  const render = (nodes) =>
    nodes
      .map((node) => {
        switch (node.type) {
          case "text":
            return escapeText(node.value);
          case "bold":
            return `*${render(node.children ?? [])}*`;
          case "italic":
            return `_${render(node.children ?? [])}_`;
          case "strike":
            return `~${render(node.children ?? [])}~`;
          case "code":
            return `\`${escapeCode(node.value)}\``;
          case "codeBlock":
            return `\`\`\`${node.language || ""}\n${escapeCode(node.value)}\n\`\`\``;
          default:
            return "";
        }
      })
      .join("");
  return render(parseRichText(input));
}

/**
 * Render to HTML for the visual "how it will look" preview bubble.
 *
 * Text nodes are HTML-escaped before any markup is added, so a message
 * containing `<script>` previews as text rather than executing.
 *
 * @param {string} input
 * @returns {string} HTML
 */
export function toPreviewHtml(input) {
  const escapeHtml = (value) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const render = (nodes) =>
    nodes
      .map((node) => {
        switch (node.type) {
          case "text":
            return escapeHtml(node.value).replace(/\n/g, "<br/>");
          case "bold":
            return `<strong>${render(node.children ?? [])}</strong>`;
          case "italic":
            return `<em>${render(node.children ?? [])}</em>`;
          case "strike":
            return `<s>${render(node.children ?? [])}</s>`;
          case "code":
            return `<code class="rt-code">${escapeHtml(node.value)}</code>`;
          case "codeBlock":
            return `<pre class="rt-pre"${
              node.language ? ` data-lang="${escapeHtml(node.language)}"` : ""
            }><code>${escapeHtml(node.value)}</code></pre>`;
          default:
            return "";
        }
      })
      .join("");
  return render(parseRichText(input));
}

/**
 * @param {string} input
 * @returns {string} formatting removed
 */
export function toPlainText(input) {
  const render = (nodes) =>
    nodes
      .map((node) =>
        node.type === "text" || LITERAL_TYPES.has(node.type)
          ? (node.value ?? "")
          : render(node.children ?? []),
      )
      .join("");
  return render(parseRichText(input));
}

/**
 * The markers each style uses in the canonical syntax.
 *
 * Italic is `__`, not `*`: with `**bold**` in the same syntax, a single-`*`
 * italic marker makes the toggle ambiguous — wrapping a bold run in `*…*`
 * produces `***x***`, and un-toggling it strips one `*` off each side of the
 * bold markers instead.
 */
export const MARKERS = {
  bold: { prefix: "**", suffix: "**", label: "Bold", icon: "fa-bold" },
  italic: { prefix: "__", suffix: "__", label: "Italic", icon: "fa-italic" },
  strike: {
    prefix: "~~",
    suffix: "~~",
    label: "Strikethrough",
    icon: "fa-strikethrough",
  },
  code: { prefix: "`", suffix: "`", label: "Inline code", icon: "fa-code" },
  codeBlock: {
    prefix: "```\n",
    suffix: "\n```",
    label: "Code block",
    icon: "fa-file-code",
    // Fences must own whole lines, so the insertion is nudged onto its own.
    block: true,
  },
};

/**
 * Wrap (or unwrap) the current selection in a textarea with a style's markers.
 *
 * Three cases are handled, which is what makes the toolbar buttons behave like
 * a toggle rather than an "add more markers" button:
 *
 *  1. the markers sit just outside the selection (`**|bold|**`) — strip them;
 *  2. the selection includes them (`|**bold**|`) — strip them;
 *  3. neither — wrap.
 *
 * @param {string} value current text
 * @param {number} start selection start
 * @param {number} end selection end
 * @param {keyof MARKERS} style
 * @returns {{value: string, selectionStart: number, selectionEnd: number}}
 */
export function applyMarker(value, start, end, style) {
  const marker = MARKERS[style];
  if (!marker) return { value, selectionStart: start, selectionEnd: end };

  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  // Case 1: already wrapped, markers outside the selection.
  if (
    selected &&
    before.endsWith(marker.prefix) &&
    after.startsWith(marker.suffix)
  ) {
    return {
      value:
        before.slice(0, -marker.prefix.length) +
        selected +
        after.slice(marker.suffix.length),
      selectionStart: start - marker.prefix.length,
      selectionEnd: end - marker.prefix.length,
    };
  }

  // Case 2: already wrapped, markers inside the selection.
  if (
    selected.length > marker.prefix.length + marker.suffix.length &&
    selected.startsWith(marker.prefix) &&
    selected.endsWith(marker.suffix)
  ) {
    const inner = selected.slice(
      marker.prefix.length,
      selected.length - marker.suffix.length,
    );
    return {
      value: before + inner + after,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  // Case 3: wrap. A block marker needs its fences on their own lines, so a
  // newline is inserted first when the cursor isn't already at a line start.
  const leadingBreak =
    marker.block && before && !before.endsWith("\n") ? "\n" : "";
  const trailingBreak =
    marker.block && after && !after.startsWith("\n") ? "\n" : "";
  const openMarker = leadingBreak + marker.prefix;

  return {
    value: `${before}${openMarker}${selected}${marker.suffix}${trailingBreak}${after}`,
    selectionStart: start + openMarker.length,
    selectionEnd: end + openMarker.length,
  };
}

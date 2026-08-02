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
 *   **bold**   *italic* or _italic_   ~~strike~~   `code`   ```block```
 */

const TOKEN_PATTERNS = [
  { type: "codeBlock", regex: /^```([\s\S]*?)```/ },
  { type: "code", regex: /^`([^`\n]+)`/ },
  { type: "bold", regex: /^\*\*([\s\S]+?)\*\*/ },
  { type: "strike", regex: /^~~([\s\S]+?)~~/ },
  { type: "italic", regex: /^\*([^*\n]+?)\*/ },
  { type: "italic", regex: /^_([^_\n]+?)_/ },
];

const LITERAL_TYPES = new Set(["code", "codeBlock"]);

/**
 * @param {string} input
 * @returns {{type: string, value?: string, children?: any[]}[]}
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
    const rest = source.slice(index);
    let matched = false;

    for (const { type, regex } of TOKEN_PATTERNS) {
      const match = regex.exec(rest);
      if (!match) continue;
      flushText();
      nodes.push(
        LITERAL_TYPES.has(type)
          ? { type, value: match[1] }
          : { type, children: parseRichText(match[1]) },
      );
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
          case "codeBlock":
            return `\`\`\`${node.value ?? ""}\`\`\``;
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
            return `\`\`\`\n${escapeCode(node.value)}\n\`\`\``;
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
            return `<code>${escapeHtml(node.value)}</code>`;
          case "codeBlock":
            return `<pre><code>${escapeHtml(node.value)}</code></pre>`;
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

/** The markers each style uses in the canonical syntax. */
export const MARKERS = {
  bold: { prefix: "**", suffix: "**", label: "Bold", icon: "fa-bold" },
  italic: { prefix: "*", suffix: "*", label: "Italic", icon: "fa-italic" },
  strike: {
    prefix: "~~",
    suffix: "~~",
    label: "Strikethrough",
    icon: "fa-strikethrough",
  },
  code: { prefix: "`", suffix: "`", label: "Monospace", icon: "fa-code" },
};

/**
 * Wrap (or unwrap) the current selection in a textarea with a style's markers.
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

  // Toggling off: the selection is already wrapped, so strip the markers.
  if (
    before.endsWith(marker.prefix) &&
    after.startsWith(marker.suffix) &&
    selected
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

  return {
    value: `${before}${marker.prefix}${selected}${marker.suffix}${after}`,
    selectionStart: start + marker.prefix.length,
    selectionEnd: end + marker.prefix.length,
  };
}

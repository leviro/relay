/**
 * Cross-platform rich text.
 *
 * WhatsApp and Telegram both call their formatting "markdown" and then disagree
 * on the syntax:
 *
 *   | style   | WhatsApp        | Telegram (MarkdownV2) |
 *   |---------|-----------------|-----------------------|
 *   | bold    | `*bold*`        | `*bold*`              |
 *   | italic  | `_italic_`      | `_italic_`            |
 *   | strike  | `~strike~`      | `~strike~`            |
 *   | mono    | ` ```mono``` `  | `` `mono` ``          |
 *
 * ...and, more importantly, Telegram's MarkdownV2 requires a long list of
 * characters to be backslash-escaped anywhere in the message, while WhatsApp
 * requires no escaping at all. Sending the same literal string to both is how
 * you get a Telegram 400 or a WhatsApp message full of stray backslashes.
 *
 * So the app stores one **canonical** form — the commonmark-ish syntax users
 * expect from every other editor:
 *
 *   **bold**   *italic* or _italic_   ~~strike~~   `code`   ```block```
 *
 * ...parses it once, and renders per platform. Composing is therefore
 * platform-independent: the same draft can go to both.
 */

/** @typedef {{type: string, value?: string, children?: Node[]}} Node */

const TOKEN_PATTERNS = [
  // Order matters: the longer fences must be tried before their prefixes.
  { type: "codeBlock", regex: /^```([\s\S]*?)```/ },
  { type: "code", regex: /^`([^`\n]+)`/ },
  { type: "bold", regex: /^\*\*([\s\S]+?)\*\*/ },
  { type: "strike", regex: /^~~([\s\S]+?)~~/ },
  { type: "italic", regex: /^\*([^*\n]+?)\*/ },
  { type: "italic", regex: /^_([^_\n]+?)_/ },
];

/** Styles whose content is literal and must not be parsed further. */
const LITERAL_TYPES = new Set(["code", "codeBlock"]);

/**
 * Parse canonical markdown into a small node tree.
 *
 * Unclosed or unknown markers stay literal text rather than throwing, so a
 * half-typed message still previews and still sends.
 *
 * @param {string} input
 * @returns {Node[]}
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
 * Strip all formatting — used for previews, search and log lines.
 *
 * @param {string} input canonical markdown
 * @returns {string}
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
 * Render for WhatsApp.
 *
 * WhatsApp does no escaping, so its markers are emitted literally. A `*` that
 * the user typed as content is left alone — WhatsApp only treats it as a
 * marker when it wraps a run of text, which is exactly what the parser already
 * decided.
 *
 * @param {string} input canonical markdown
 * @returns {string}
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
            return `\`\`\`${node.value ?? ""}\`\`\``;
          default:
            return "";
        }
      })
      .join("");
  return render(parseRichText(input));
}

// Every character Telegram's MarkdownV2 requires to be escaped, per
// https://core.telegram.org/bots/api#markdownv2-style
const TELEGRAM_ESCAPE = /[_*[\]()~`>#+\-=|{}.!\\]/g;

/**
 * @param {string} value
 * @returns {string}
 */
function escapeTelegram(value) {
  return String(value ?? "").replace(TELEGRAM_ESCAPE, (char) => `\\${char}`);
}

// Inside a code span only the backtick and backslash are special.
const TELEGRAM_CODE_ESCAPE = /[`\\]/g;

/**
 * Render for Telegram MarkdownV2, with the escaping the API demands.
 *
 * @param {string} input canonical markdown
 * @returns {string}
 */
export function toTelegram(input) {
  const render = (nodes) =>
    nodes
      .map((node) => {
        switch (node.type) {
          case "text":
            return escapeTelegram(node.value);
          case "bold":
            return `*${render(node.children ?? [])}*`;
          case "italic":
            return `_${render(node.children ?? [])}_`;
          case "strike":
            return `~${render(node.children ?? [])}~`;
          case "code":
            return `\`${String(node.value ?? "").replace(TELEGRAM_CODE_ESCAPE, (c) => `\\${c}`)}\``;
          case "codeBlock":
            return `\`\`\`\n${String(node.value ?? "").replace(TELEGRAM_CODE_ESCAPE, (c) => `\\${c}`)}\n\`\`\``;
          default:
            return "";
        }
      })
      .join("");
  return render(parseRichText(input));
}

/**
 * Render for the platform a message is going to.
 *
 * @param {string} input canonical markdown
 * @param {"whatsapp"|"telegram"} platform
 * @returns {string}
 */
export function renderFor(input, platform) {
  return platform === "telegram" ? toTelegram(input) : toWhatsApp(input);
}

/**
 * Convert WhatsApp's own syntax into the canonical form — used when importing
 * an existing template written the WhatsApp way.
 *
 * @param {string} input
 * @returns {string}
 */
export function fromWhatsApp(input) {
  // Code spans are lifted out first so their contents are not rewritten, then
  // restored once the surrounding markers have been converted. U+FFFC (object
  // replacement character) is the sentinel: it is not a control character and
  // does not occur in real message text.
  const codeSpans = [];
  const withPlaceholders = String(input ?? "").replace(
    /```([\s\S]*?)```/g,
    (_match, code) => {
      codeSpans.push(code);
      return `\uFFFC${codeSpans.length - 1}\uFFFC`;
    },
  );

  const converted = withPlaceholders
    .replace(/\*([^*\n]+?)\*/g, "**$1**")
    .replace(/~([^~\n]+?)~/g, "~~$1~~");

  return converted.replace(
    /\uFFFC(\d+)\uFFFC/g,
    (_match, index) => `\`${codeSpans[Number(index)]}\``,
  );
}

/** Style types that become a Telegram formatting entity. Order doesn't matter. */
const ENTITY_TYPES = new Set(["bold", "italic", "strike", "code", "codeBlock"]);

/**
 * Render to plain text plus a flat list of formatting spans, for Telegram's
 * MTProto API (used by the personal-account client) — which takes structural
 * `MessageEntity` offset/length pairs instead of the Bot API's escaped
 * MarkdownV2 text. Offsets are UTF-16 code units, which is exactly what a JS
 * string index already is, so no surrogate-pair bookkeeping is needed.
 *
 * @param {string} input canonical markdown
 * @returns {{text: string, spans: {type: string, offset: number, length: number}[]}}
 */
export function toEntitySpans(input) {
  let text = "";
  const spans = [];

  const walk = (nodes) => {
    for (const node of nodes) {
      if (node.type === "text") {
        text += node.value ?? "";
        continue;
      }
      const start = text.length;
      if (LITERAL_TYPES.has(node.type)) {
        text += node.value ?? "";
      } else {
        walk(node.children ?? []);
      }
      if (ENTITY_TYPES.has(node.type)) {
        spans.push({
          type: node.type,
          offset: start,
          length: text.length - start,
        });
      }
    }
  };

  walk(parseRichText(input));
  return { text, spans };
}

/**
 * Both renderings plus the plain-text fallback, for the compose preview.
 *
 * @param {string} input canonical markdown
 * @returns {{canonical: string, whatsapp: string, telegram: string, plain: string}}
 */
export function renderPreview(input) {
  return {
    canonical: String(input ?? ""),
    whatsapp: toWhatsApp(input),
    telegram: toTelegram(input),
    plain: toPlainText(input),
  };
}

export default {
  parseRichText,
  toPlainText,
  toWhatsApp,
  toTelegram,
  toEntitySpans,
  fromWhatsApp,
  renderFor,
  renderPreview,
};

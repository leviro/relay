/**
 * Poll and interactive WhatsApp message content.
 *
 * Baileys 7 has a first-class API for polls (`sendMessage(jid, { poll })`) but
 * none for interactive messages: the protobuf definitions ship with the
 * library and nothing assembles them, so `sendMessage(jid, { text, buttons })`
 * silently drops the buttons and delivers a plain `extendedTextMessage`. This
 * module is that missing layer.
 *
 * Three things have to be right or the buttons vanish with no error:
 *
 *  1. The content is a raw `interactiveMessage`, handed to
 *     `generateWAMessageFromContent` — the sugar path will not build one.
 *  2. Every button's parameters are a JSON **string** in `buttonParamsJson`,
 *     not a nested message.
 *  3. The send must attach the `biz > interactive > native_flow` binary node
 *     that the official client emits (see `nativeFlowNodes` below). Without it
 *     WhatsApp ignores the interactive payload entirely and shows plain text.
 *
 * Both buttons and list menus are native flow: `quick_reply` for buttons,
 * `single_select` for a menu. The older `buttonsMessage`/`listMessage` protos
 * are not used — native flow is what renders.
 *
 * Everything except `nativeFlowNodes` is pure, so the shapes can be asserted
 * without a socket. That matters more than usual here: a malformed payload
 * fails *silently* on a real device, so the tests are the only fast feedback.
 */

import { proto } from "baileys";

/** WhatsApp renders at most three quick replies; past that it needs a list. */
export const MAX_QUICK_REPLIES = 3;
/** Native flow tolerates more buttons, but the bubble becomes unusable. */
export const MAX_BUTTONS = 10;
export const MAX_LIST_SECTIONS = 10;
export const MAX_LIST_ROWS = 10;
export const MAX_POLL_OPTIONS = 12;
export const MIN_POLL_OPTIONS = 2;

/**
 * Button kinds a message may carry. `reply` sends the label back as a message;
 * the other three are call-to-action buttons the client handles locally.
 */
export const BUTTON_TYPES = ["reply", "url", "call", "copy"];

const NATIVE_FLOW_NAME = {
  reply: "quick_reply",
  url: "cta_url",
  call: "cta_call",
  copy: "cta_copy",
};

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function requireText(value, label) {
  const trimmed = text(value);
  if (!trimmed) throw new Error(`${label} is required`);
  return trimmed;
}

/* ------------------------------------------------------------------ polls */

/**
 * Validate and normalise a poll.
 *
 * Duplicate options are rejected rather than deduplicated: WhatsApp keys a
 * vote by the option's text, so two identical options make the tally
 * ambiguous and the result unreadable.
 *
 * @param {{name?: string, options?: unknown[], selectableCount?: number}} input
 * @returns {{name: string, options: string[], selectableCount: number}}
 */
export function normalizePoll(input = {}) {
  const name = requireText(input.name, "Poll question");
  const options = (Array.isArray(input.options) ? input.options : [])
    .map(text)
    .filter(Boolean);

  if (options.length < MIN_POLL_OPTIONS) {
    throw new Error(`A poll needs at least ${MIN_POLL_OPTIONS} options`);
  }
  if (options.length > MAX_POLL_OPTIONS) {
    throw new Error(`A poll takes at most ${MAX_POLL_OPTIONS} options`);
  }
  if (new Set(options).size !== options.length) {
    throw new Error("Poll options must be unique");
  }

  const requested = Number(input.selectableCount);
  const selectableCount = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), options.length)
    : 1;

  return { name, options, selectableCount };
}

/**
 * Baileys content for a poll. Polls go through `sendMessage` rather than
 * `relayMessage` — the library builds and encrypts them itself, including the
 * message secret that lets it decrypt votes later.
 *
 * @param {object} input
 * @returns {{poll: {name: string, values: string[], selectableCount: number}}}
 */
export function buildPollContent(input) {
  const poll = normalizePoll(input);
  return {
    poll: {
      name: poll.name,
      values: poll.options,
      selectableCount: poll.selectableCount,
    },
  };
}

/* ---------------------------------------------------------------- buttons */

function normalizeButton(button, index) {
  const type = text(button?.type) || "reply";
  if (!BUTTON_TYPES.includes(type)) {
    throw new Error(`Unknown button type "${type}"`);
  }

  const label = requireText(button?.text, `Button ${index + 1} label`);
  const normalized = {
    type,
    text: label,
    // The id is what comes back in the reply, so a caller that supplied one
    // keeps its own correlation key.
    id: text(button?.id) || `btn_${index + 1}`,
  };

  if (type === "url") {
    const url = requireText(button?.url, `Button "${label}" URL`);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error(`Button "${label}" needs a valid URL`);
    }
    // Only http(s): a `javascript:` or `data:` URL in a button is a phishing
    // vector, and WhatsApp will not render anything else anyway.
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Button "${label}" URL must be http or https`);
    }
    normalized.url = parsed.toString();
  }

  if (type === "call") {
    normalized.phoneNumber = requireText(
      button?.phoneNumber,
      `Button "${label}" phone number`,
    );
  }

  if (type === "copy") {
    normalized.copyCode = requireText(
      button?.copyCode,
      `Button "${label}" copy text`,
    );
  }

  return normalized;
}

/**
 * Validate and normalise a buttons message.
 *
 * @param {object} input
 * @returns {{body: string, footer: string, title: string, buttons: object[]}}
 */
export function normalizeInteractive(input = {}) {
  const body = requireText(input.body, "Message body");
  const buttons = (Array.isArray(input.buttons) ? input.buttons : []).map(
    normalizeButton,
  );

  if (buttons.length === 0) throw new Error("Add at least one button");
  if (buttons.length > MAX_BUTTONS) {
    throw new Error(`A message takes at most ${MAX_BUTTONS} buttons`);
  }
  if (new Set(buttons.map((button) => button.id)).size !== buttons.length) {
    throw new Error("Button ids must be unique");
  }

  // WhatsApp caps quick replies at three. Call-to-action buttons are not
  // subject to that cap, so only the reply ones are counted — a message with
  // three replies plus a URL button is fine.
  const replies = buttons.filter((button) => button.type === "reply");
  if (replies.length > MAX_QUICK_REPLIES) {
    throw new Error(
      `WhatsApp shows at most ${MAX_QUICK_REPLIES} reply buttons — use a list menu for more options`,
    );
  }

  return {
    body,
    footer: text(input.footer),
    title: text(input.title),
    buttons,
  };
}

function nativeFlowParams(button) {
  switch (button.type) {
    case "url":
      return {
        display_text: button.text,
        url: button.url,
        merchant_url: button.url,
      };
    case "call":
      return { display_text: button.text, phone_number: button.phoneNumber };
    case "copy":
      return { display_text: button.text, copy_code: button.copyCode };
    default:
      return { display_text: button.text, id: button.id };
  }
}

/**
 * @param {object} input
 * @returns {import("baileys").proto.IMessage}
 */
export function buildButtonsMessage(input) {
  const { body, footer, title, buttons } = normalizeInteractive(input);
  return interactiveContent({
    body,
    footer,
    title,
    buttons: buttons.map((button) => ({
      name: NATIVE_FLOW_NAME[button.type],
      buttonParamsJson: JSON.stringify(nativeFlowParams(button)),
    })),
  });
}

/* ------------------------------------------------------------------- list */

/**
 * Validate and normalise a list menu.
 *
 * @param {object} input
 * @returns {{body: string, footer: string, title: string, buttonText: string, sections: object[]}}
 */
export function normalizeList(input = {}) {
  const body = requireText(input.body, "Message body");
  const buttonText = requireText(input.buttonText, "List button label");
  const rawSections = Array.isArray(input.sections) ? input.sections : [];

  if (rawSections.length === 0) throw new Error("Add at least one section");
  if (rawSections.length > MAX_LIST_SECTIONS) {
    throw new Error(`A list takes at most ${MAX_LIST_SECTIONS} sections`);
  }

  const seenRowIds = new Set();
  const sections = rawSections.map((section, sectionIndex) => {
    const rows = (Array.isArray(section?.rows) ? section.rows : []).map(
      (row, rowIndex) => {
        const title = requireText(
          row?.title,
          `Section ${sectionIndex + 1} row ${rowIndex + 1} title`,
        );
        // The row id comes back when the recipient picks it, so it has to be
        // unique across the whole message, not just within its section.
        const id = text(row?.id) || `row_${sectionIndex + 1}_${rowIndex + 1}`;
        if (seenRowIds.has(id)) {
          throw new Error(`Duplicate list row id "${id}"`);
        }
        seenRowIds.add(id);
        return { id, title, description: text(row?.description) };
      },
    );

    if (rows.length === 0) {
      throw new Error(`Section ${sectionIndex + 1} needs at least one row`);
    }
    if (rows.length > MAX_LIST_ROWS) {
      throw new Error(
        `Section ${sectionIndex + 1} takes at most ${MAX_LIST_ROWS} rows`,
      );
    }

    return { title: text(section?.title), rows };
  });

  return {
    body,
    buttonText,
    footer: text(input.footer),
    title: text(input.title),
    sections,
  };
}

/**
 * A list menu: one `single_select` native-flow button whose sections live in
 * its `buttonParamsJson`.
 *
 * @param {object} input
 * @returns {import("baileys").proto.IMessage}
 */
export function buildListMessage(input) {
  const { body, footer, title, buttonText, sections } = normalizeList(input);

  return interactiveContent({
    body,
    footer,
    title,
    buttons: [
      {
        name: "single_select",
        buttonParamsJson: JSON.stringify({
          title: buttonText,
          sections: sections.map((section) => ({
            title: section.title,
            highlight_label: "",
            rows: section.rows.map((row) => ({
              header: "",
              title: row.title,
              description: row.description,
              id: row.id,
            })),
          })),
        }),
      },
    ],
  });
}

/* -------------------------------------------------------------- assembly */

/**
 * @param {{body: string, footer?: string, title?: string, buttons: object[]}} parts
 * @returns {import("baileys").proto.IMessage}
 */
function interactiveContent({ body, footer, title, buttons }) {
  const message = {
    body: { text: body },
    nativeFlowMessage: { buttons, messageParamsJson: "" },
  };
  if (footer) message.footer = { text: footer };
  if (title) {
    message.header = { title, subtitle: "", hasMediaAttachment: false };
  }

  return {
    interactiveMessage: proto.Message.InteractiveMessage.create(message),
  };
}

/**
 * The binary nodes the official client sends alongside an interactive message.
 *
 * This is the part with no documentation and no error when it is wrong: omit
 * it and WhatsApp delivers the message with the interactive payload silently
 * stripped. The `bot` node belongs on 1:1 chats only — including it on a group
 * send makes the message fail.
 *
 * @param {string} jid
 * @param {boolean} isGroup
 * @returns {object[]}
 */
export function nativeFlowNodes(isGroup) {
  const nodes = [
    {
      tag: "biz",
      attrs: {},
      content: [
        {
          tag: "interactive",
          attrs: { type: "native_flow", v: "1" },
          content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }],
        },
      ],
    },
  ];
  if (!isGroup) nodes.push({ tag: "bot", attrs: { biz_bot: "1" } });
  return nodes;
}

/* -------------------------------------------------------------- dispatch */

/** Message types this module can build, as stored on a job. */
export const INTERACTIVE_TYPES = ["poll", "buttons", "list"];

/**
 * Validate a payload without building the proto.
 *
 * Called in the API process so a bad request is rejected synchronously, rather
 * than letting the worker fail the job minutes later — which for a scheduled
 * send could be days later.
 *
 * @param {string} type
 * @param {object} payload
 * @returns {object} the normalized payload to store
 */
export function normalizeInteractivePayload(type, payload) {
  switch (type) {
    case "poll":
      return normalizePoll(payload);
    case "buttons":
      return normalizeInteractive(payload);
    case "list":
      return normalizeList(payload);
    default:
      throw new Error(`Unsupported interactive message type "${type}"`);
  }
}

/**
 * Build the `proto.IMessage` for a stored payload.
 *
 * Polls are absent on purpose: they go through `sendMessage`, so
 * `buildPollContent` is their entry point.
 *
 * @param {string} type
 * @param {object} payload
 * @returns {import("baileys").proto.IMessage}
 */
export function buildInteractiveProto(type, payload) {
  switch (type) {
    case "buttons":
      return buildButtonsMessage(payload);
    case "list":
      return buildListMessage(payload);
    default:
      throw new Error(`Unsupported interactive message type "${type}"`);
  }
}

/**
 * A plain-text rendering of an interactive message.
 *
 * Stored alongside the payload so the dashboard, the queue list and the
 * mirrored copy sent to Telegram have something to show — and so a recipient
 * whose client strips the buttons still gets the options as text.
 *
 * @param {string} type
 * @param {object} payload
 * @returns {string}
 */
export function interactivePreviewText(type, payload) {
  if (type === "poll") {
    return [payload.name, ...(payload.options || []).map((o) => `• ${o}`)].join(
      "\n",
    );
  }
  if (type === "list") {
    const rows = (payload.sections || []).flatMap((section) =>
      (section.rows || []).map((row) => `• ${row.title}`),
    );
    return [payload.body, ...rows].join("\n");
  }
  const labels = (payload.buttons || []).map((button) => `[${button.text}]`);
  return [payload.body, labels.join(" ")].filter(Boolean).join("\n");
}

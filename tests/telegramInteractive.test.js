import {
  buildTelegramPoll,
  buildTelegramReplyMarkup,
  checkTelegramInteractive,
  TELEGRAM_POLL_MAX_OPTIONS,
} from "../src/lib/telegramInteractive.js";

/**
 * Telegram supports all three formats natively, but the button vocabulary is
 * not WhatsApp's, and the wrong shape fails the whole send with a 400 rather
 * than degrading. These assertions pin the mapping.
 */

describe("polls", () => {
  test("builds sendPoll parameters", () => {
    expect(
      buildTelegramPoll(
        { name: "Lunch?", options: ["Pizza", "Salad"], selectableCount: 1 },
        "-100123",
      ),
    ).toEqual({
      chat_id: "-100123",
      question: "Lunch?",
      // Objects, not bare strings: Bot API 7.3 replaced the string array with
      // InputPollOption, and current servers ignore the old form.
      options: [{ text: "Pizza" }, { text: "Salad" }],
      allows_multiple_answers: false,
      is_anonymous: true,
    });
  });

  test("multiple selection maps to allows_multiple_answers", () => {
    const poll = buildTelegramPoll(
      { name: "Pick", options: ["a", "b", "c"], selectableCount: 3 },
      1,
    );
    expect(poll.allows_multiple_answers).toBe(true);
  });

  test("enforces Telegram's own limits, which differ from WhatsApp's", () => {
    expect(() =>
      buildTelegramPoll({ name: "", options: ["a", "b"] }, 1),
    ).toThrow(/question/i);
    expect(() => buildTelegramPoll({ name: "q", options: ["a"] }, 1)).toThrow(
      /at least 2/i,
    );
    expect(() =>
      buildTelegramPoll(
        {
          name: "q",
          options: Array.from(
            { length: TELEGRAM_POLL_MAX_OPTIONS + 1 },
            (_, i) => `option ${i}`,
          ),
        },
        1,
      ),
    ).toThrow(/at most/i);
    expect(() =>
      buildTelegramPoll({ name: "x".repeat(301), options: ["a", "b"] }, 1),
    ).toThrow(/300/);
  });
});

describe("buttons", () => {
  test("link and copy become an inline keyboard", () => {
    const { kind, replyMarkup } = buildTelegramReplyMarkup("buttons", {
      body: "Your order",
      buttons: [
        { type: "url", text: "Track", url: "https://example.com/t/1" },
        { type: "copy", text: "Coupon", copyCode: "SAVE10" },
      ],
    });

    expect(kind).toBe("inline");
    expect(replyMarkup.inline_keyboard).toEqual([
      [{ text: "Track", url: "https://example.com/t/1" }],
      [{ text: "Coupon", copy_text: { text: "SAVE10" } }],
    ]);
  });

  test("a call becomes a copy-the-number button", () => {
    // Telegram has no call button and refuses `tel:` in an inline URL, so the
    // number is offered for copying instead of the send failing.
    const { replyMarkup } = buildTelegramReplyMarkup("buttons", {
      body: "x",
      buttons: [
        { type: "call", text: "Call us", phoneNumber: "+201000000000" },
      ],
    });
    expect(replyMarkup.inline_keyboard[0][0]).toEqual({
      text: "Call us",
      copy_text: { text: "+201000000000" },
    });
  });

  test("quick replies become a reply keyboard, not callback_data", () => {
    // A callback button needs the bot to answer a `callback_query`; this app
    // has no inbound receiver, so the recipient would tap and watch a spinner
    // forever. A reply keyboard sends the text back with no receiver at all.
    const { kind, replyMarkup } = buildTelegramReplyMarkup("buttons", {
      body: "Confirm?",
      buttons: [
        { type: "reply", text: "Yes" },
        { type: "reply", text: "No" },
      ],
    });

    expect(kind).toBe("keyboard");
    expect(replyMarkup.keyboard).toEqual([[{ text: "Yes" }], [{ text: "No" }]]);
    expect(replyMarkup.one_time_keyboard).toBe(true);
    expect(JSON.stringify(replyMarkup)).not.toContain("callback_data");
  });

  test("mixing quick replies with call-to-action buttons is refused", () => {
    // One `reply_markup` per message, so one of the two groups would be
    // silently dropped. Refusing says so instead.
    expect(() =>
      buildTelegramReplyMarkup("buttons", {
        body: "x",
        buttons: [
          { type: "reply", text: "Yes" },
          { type: "url", text: "Site", url: "https://example.com" },
        ],
      }),
    ).toThrow(/cannot be combined/i);
  });

  test("a non-http link is refused before Telegram rejects the send", () => {
    expect(() =>
      buildTelegramReplyMarkup("buttons", {
        body: "x",
        buttons: [{ type: "url", text: "Go", url: "tel:+201000000000" }],
      }),
    ).toThrow(/http or https/i);
  });
});

describe("list menus", () => {
  test("become a reply keyboard of every row, flattened across sections", () => {
    // Telegram has no selection sheet. A reply keyboard is the closest match:
    // tapping sends the row's text back, which is what a WhatsApp list
    // selection does.
    const { kind, replyMarkup } = buildTelegramReplyMarkup("list", {
      body: "Pick a service",
      buttonText: "Open menu",
      sections: [
        { title: "Design", rows: [{ title: "Logo" }, { title: "Website" }] },
        { title: "Other", rows: [{ title: "Consulting" }] },
      ],
    });

    expect(kind).toBe("keyboard");
    expect(replyMarkup.keyboard).toEqual([
      [{ text: "Logo" }],
      [{ text: "Website" }],
      [{ text: "Consulting" }],
    ]);
    expect(replyMarkup.input_field_placeholder).toBe("Open menu");
  });
});

describe("checkTelegramInteractive", () => {
  test("reports the reason rather than throwing, for the compose form", () => {
    expect(
      checkTelegramInteractive("poll", { name: "q", options: ["a", "b"] }),
    ).toEqual({ ok: true });

    const verdict = checkTelegramInteractive("poll", {
      name: "q",
      options: ["a"],
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/at least 2/i);
  });
});

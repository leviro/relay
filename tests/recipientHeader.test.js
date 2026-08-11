import { headerSubtitle } from "../client/src/lib/recipientHeader.js";

/**
 * The header's second line. Every assertion here is really the same one: the
 * preview says what it knows and stays silent otherwise, because an operator
 * cannot tell a plausible guess from a fact.
 */

const t = (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key);
const formatTime = () => "10:30";

describe("presence wins when it is known", () => {
  test("online renders as online, and is flagged so the header can brighten it", () => {
    expect(headerSubtitle({ presence: "online" }, { t, formatTime })).toEqual({
      subtitle: "preview.presenceOnline",
      online: true,
    });
  });

  test("offline with a shared timestamp shows the time", () => {
    expect(
      headerSubtitle(
        { presence: "offline", presenceSeenAt: "2026-01-01T10:30:00.000Z" },
        { t, formatTime },
      ),
    ).toEqual({
      subtitle: 'preview.presenceLastSeen:{"when":"10:30"}',
      online: false,
    });
  });

  test("offline without one falls back to the vaguer truth", () => {
    // Telegram only sends an exact timestamp when the account shares it.
    expect(
      headerSubtitle({ presence: "offline" }, { t, formatTime }).subtitle,
    ).toBe("preview.presenceRecently");
  });

  test("the fuzzy buckets each have their own wording", () => {
    expect(headerSubtitle({ presence: "recently" }, { t }).subtitle).toBe(
      "preview.presenceRecently",
    );
    expect(headerSubtitle({ presence: "withinWeek" }, { t }).subtitle).toBe(
      "preview.presenceWithinWeek",
    );
    expect(headerSubtitle({ presence: "withinMonth" }, { t }).subtitle).toBe(
      "preview.presenceWithinMonth",
    );
  });
});

describe("without presence, it says what it can count", () => {
  test("a group shows members", () => {
    expect(
      headerSubtitle({ kind: "group", memberCount: 42 }, { t }).subtitle,
    ).toBe('preview.memberCount:{"count":42}');
  });

  test("a channel shows subscribers, which is the word the app uses", () => {
    expect(
      headerSubtitle({ kind: "channel", memberCount: 8_000 }, { t }).subtitle,
    ).toBe('preview.subscriberCount:{"count":8000}');
  });

  test("a bot falls back to its username", () => {
    expect(
      headerSubtitle({ kind: "bot", username: "leviro_bot" }, { t }).subtitle,
    ).toBe("@leviro_bot");
  });
});

describe("silence is the default", () => {
  test("a contact with nothing known gets no second line at all", () => {
    // This is what WhatsApp itself renders, and what the old preview got wrong
    // by hard-coding "online" under every recipient.
    expect(headerSubtitle({ kind: "person" }, { t })).toEqual({
      subtitle: null,
      online: false,
    });
  });

  test("no profile at all is also silent", () => {
    expect(headerSubtitle(null, { t })).toEqual({
      subtitle: null,
      online: false,
    });
  });

  test("a zero member count is not rendered as '0 members'", () => {
    expect(
      headerSubtitle({ kind: "group", memberCount: 0 }, { t }).subtitle,
    ).toBeNull();
  });
});

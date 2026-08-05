import {
  EDIT_WINDOW_MINUTES,
  parseMessageKey,
  REVOKE_WINDOW_HOURS,
  revisionCapabilities,
} from "../src/lib/revisionWindows.js";

/**
 * Both windows are WhatsApp's, and both fail *silently* when exceeded: the
 * server accepts the edit or the revoke and simply doesn't apply it. Nothing
 * downstream can catch that, so these assertions are what stands between the
 * operator and a success toast for something that never happened.
 */

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60_000);
const KEY = JSON.stringify({ id: "ABCD", remoteJid: "1@s.whatsapp.net" });

const sent = (overrides = {}) => ({
  status: "completed",
  type: "text",
  jid: "1@s.whatsapp.net",
  messageKey: KEY,
  createdAt: minutesAgo(1),
  ...overrides,
});

describe("queued messages", () => {
  test("can be rewritten with no time limit, and never revoked", () => {
    // Nothing has reached WhatsApp yet, so there is nothing to recall — the
    // row offers cancel for that instead.
    for (const status of ["pending", "scheduled"]) {
      expect(revisionCapabilities({ status, type: "text" })).toEqual({
        queued: true,
        canEdit: true,
        canRevoke: false,
        editKind: "text",
        editBlockedReason: null,
      });
    }
  });

  test("a poll or list menu is editable, but through its own builder", () => {
    // Their body lives in `interactive`, not in `text`. Offering a text box
    // would silently drop the options, so the row says which editor to open
    // rather than refusing the edit outright.
    for (const type of ["poll", "buttons", "list"]) {
      expect(revisionCapabilities({ status: "pending", type })).toMatchObject({
        canEdit: true,
        editKind: "interactive",
      });
    }
  });

  test("age is irrelevant while queued", () => {
    const old = { status: "scheduled", type: "text", createdAt: minutesAgo(0) };
    expect(revisionCapabilities(old).canEdit).toBe(true);
  });
});

describe("delivered messages", () => {
  test("both actions are offered inside both windows", () => {
    expect(revisionCapabilities(sent())).toEqual({
      queued: false,
      canEdit: true,
      canRevoke: true,
      editKind: "text",
      editBlockedReason: null,
    });
  });

  test("edit closes after its window while revoke stays open", () => {
    const stale = sent({ createdAt: minutesAgo(EDIT_WINDOW_MINUTES + 1) });
    expect(revisionCapabilities(stale)).toMatchObject({
      canEdit: false,
      canRevoke: true,
    });
  });

  test("revoke closes after its own, longer window", () => {
    const ancient = sent({
      createdAt: minutesAgo(REVOKE_WINDOW_HOURS * 60 + 1),
    });
    expect(revisionCapabilities(ancient)).toMatchObject({
      canEdit: false,
      canRevoke: false,
    });
  });

  test("`sentAt` wins over `createdAt`", () => {
    // A scheduled message was created long before it was sent; dating the
    // window from creation would close it before the message even went out.
    const scheduledLongAgo = sent({
      createdAt: minutesAgo(60 * 24),
      sentAt: minutesAgo(2),
    });
    expect(revisionCapabilities(scheduledLongAgo).canEdit).toBe(true);
  });

  test("a message with no stored key can be neither edited nor recalled", () => {
    // WhatsApp addresses both operations by key. Without one there is nothing
    // to point at, however recent the message is.
    expect(revisionCapabilities(sent({ messageKey: null }))).toMatchObject({
      canEdit: false,
      canRevoke: false,
    });
  });

  test("a recalled message is not offered again", () => {
    expect(
      revisionCapabilities(sent({ revokedAt: minutesAgo(1) })),
    ).toMatchObject({ canEdit: false, canRevoke: false });
  });

  test("a delivered poll can be recalled but never edited", () => {
    // WhatsApp's edit protocol replaces a message's text. There is no
    // equivalent for the options of a poll people may already have voted in,
    // so offering the action would produce a silent no-op.
    expect(revisionCapabilities(sent({ type: "poll" }))).toMatchObject({
      canEdit: false,
      canRevoke: true,
      editKind: null,
      // "type" is permanent; "window" is not. The row shows a different
      // tooltip for each, so conflating them would tell the operator to wait
      // for something that will never change.
      editBlockedReason: "type",
    });
  });

  test("a stale text message is blocked by the window, not by its type", () => {
    expect(
      revisionCapabilities(sent({ createdAt: minutesAgo(60) })),
    ).toMatchObject({ canEdit: false, editBlockedReason: "window" });
  });

  test("a status update can be neither edited nor recalled here", () => {
    // Statuses have their own 24-hour revoke endpoint and cannot be edited at
    // all, so this path must not offer either.
    expect(
      revisionCapabilities(sent({ jid: "status@broadcast" })),
    ).toMatchObject({ canEdit: false, canRevoke: false });
  });

  test("a failed or cancelled job offers nothing", () => {
    for (const status of ["failed", "cancelled", "processing"]) {
      expect(revisionCapabilities(sent({ status }))).toEqual({
        queued: false,
        canEdit: false,
        canRevoke: false,
        editKind: null,
        editBlockedReason: null,
      });
    }
  });

  test("a missing job offers nothing rather than throwing", () => {
    expect(revisionCapabilities(null)).toEqual({
      queued: false,
      canEdit: false,
      canRevoke: false,
      editKind: null,
      editBlockedReason: null,
    });
  });
});

describe("parseMessageKey", () => {
  test("reads the stored JSON form", () => {
    expect(parseMessageKey(KEY)).toEqual({
      id: "ABCD",
      remoteJid: "1@s.whatsapp.net",
    });
  });

  test("accepts an already-parsed object", () => {
    expect(parseMessageKey({ id: "X" })).toEqual({ id: "X" });
  });

  test("treats unusable values as absent instead of throwing", () => {
    // A record written by an older build can hold anything; an endpoint that
    // crashes on it is worse than one that reports "no key".
    expect(parseMessageKey("not json")).toBeNull();
    expect(parseMessageKey("{}")).toBeNull();
    expect(parseMessageKey({ remoteJid: "x" })).toBeNull();
    expect(parseMessageKey(null)).toBeNull();
    expect(parseMessageKey(undefined)).toBeNull();
  });
});

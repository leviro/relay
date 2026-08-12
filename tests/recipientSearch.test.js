import { jest } from "@jest/globals";

/**
 * Searching a directory on the server.
 *
 * Every recipient picker used to be handed the whole directory and filter it
 * in the browser. What replaces it has to be bounded in three places at once —
 * the query, the page and the response shape — and none of those is worth
 * anything if a typed `+` in a phone number crashes the endpoint or an
 * attacker can ask for a million rows.
 */

const queries = [];

/** Records the query it was given and answers with whatever was staged. */
function collection(name, docs = []) {
  return {
    find: jest.fn((filter, projection) => {
      const call = { name, filter, projection, sort: null, limit: null };
      queries.push(call);
      return {
        sort: (order) => {
          call.sort = order;
          return {
            limit: (n) => {
              call.limit = n;
              return { lean: async () => docs.slice(0, n) };
            },
          };
        },
      };
    }),
    countDocuments: jest.fn(async () => docs.length),
  };
}

const contacts = Array.from({ length: 120 }, (_, i) => ({
  _id: `id-${i}`,
  jid: `2010000${String(i).padStart(4, "0")}@s.whatsapp.net`,
  name: `Contact ${i}`,
  phoneNumber: `2010000${String(i).padStart(4, "0")}`,
}));

const WaContact = collection("WaContact", contacts);
const WaGroup = collection("WaGroup", [
  {
    _id: "g1",
    jid: "1@g.us",
    name: null,
    subject: "Ops",
    participantsCount: 8,
  },
]);
const WaChannel = collection("WaChannel", []);
const TelegramChat = collection("TelegramChat", [
  { _id: "t1", chatId: "-100123", title: "Announcements", type: "channel" },
]);
const TelegramUserChat = collection("TelegramUserChat", []);

jest.unstable_mockModule("../src/models/WaContact.js", () => ({ WaContact }));
jest.unstable_mockModule("../src/models/WaGroup.js", () => ({ WaGroup }));
jest.unstable_mockModule("../src/models/WaChannel.js", () => ({ WaChannel }));
jest.unstable_mockModule("../src/models/TelegramChat.js", () => ({
  TelegramChat,
}));
jest.unstable_mockModule("../src/models/TelegramUserChat.js", () => ({
  TelegramUserChat,
}));

const {
  countRecipients,
  searchPattern,
  searchRecipients,
  MAX_SEARCH_LIMIT,
  SEARCH_LIMIT,
} = await import("../src/services/recipientSearch.js");

beforeEach(() => {
  queries.length = 0;
  jest.clearAllMocks();
});

/** The `$and` conditions of the most recent query. */
const lastConditions = () => queries.at(-1).filter.$and ?? [];

describe("the query is bounded", () => {
  test("a page is a page", async () => {
    const page = await searchRecipients({ kind: "contact" });
    expect(page.options).toHaveLength(SEARCH_LIMIT);
    expect(queries.at(-1).limit).toBe(SEARCH_LIMIT);
  });

  test("a caller cannot ask for the whole directory", async () => {
    await searchRecipients({ kind: "contact", limit: 100_000 });
    expect(queries.at(-1).limit).toBe(MAX_SEARCH_LIMIT);
  });

  test("a nonsense limit falls back to the default rather than to zero", async () => {
    await searchRecipients({ kind: "contact", limit: "abc" });
    expect(queries.at(-1).limit).toBe(SEARCH_LIMIT);
  });

  test("an unknown kind is refused, not answered with an empty list", async () => {
    // An empty list would read as "you have no contacts", which is a
    // different and wrong statement.
    await expect(searchRecipients({ kind: "wat" })).rejects.toThrow(
      /Unknown recipient kind/,
    );
  });
});

describe("what gets searched", () => {
  test("the typed fragment reaches the database, not the browser", async () => {
    await searchRecipients({ kind: "contact", query: "sara" });
    // The base filter has an `$or` of its own (a contact needs a name or a
    // notify to be pickable), so the search clause is the one whose branches
    // hold patterns.
    const searchClause = lastConditions().find((condition) =>
      condition.$or?.some((entry) => Object.values(entry)[0] instanceof RegExp),
    );
    const fields = searchClause.$or.map((entry) => Object.keys(entry)[0]);
    expect(fields).toEqual(
      expect.arrayContaining(["name", "notify", "phoneNumber", "jid"]),
    );
  });

  test("regex metacharacters in a pasted phone number are literal", () => {
    // `+20 100…` would otherwise be a quantifier with nothing to repeat, and
    // the endpoint would 500 on a perfectly ordinary paste.
    const pattern = searchPattern("+20 (100) 555");
    expect(pattern.test("+20 (100) 555 66")).toBe(true);
    expect(pattern.test("20 100 555")).toBe(false);
  });

  test("an empty search is no search at all", () => {
    expect(searchPattern("   ")).toBeNull();
  });

  test("a very long term is cut before it becomes a regex", () => {
    // A pattern built from an unbounded string is the ReDoS shape even
    // without nested quantifiers.
    expect(searchPattern("a".repeat(5000)).source.length).toBeLessThanOrEqual(
      100,
    );
  });
});

describe("what each kind offers", () => {
  test("a group falls back to its subject and reports its size", async () => {
    const page = await searchRecipients({ kind: "group" });
    expect(page.options[0]).toEqual({
      value: "1@g.us",
      label: "Ops",
      meta: "8",
    });
  });

  test("a group this account cannot post in is never offered", async () => {
    await searchRecipients({ kind: "group" });
    expect(queries.at(-1).filter.$and).toContainEqual({
      canSend: { $ne: false },
    });
  });

  test("only channels this account can post to are offered", async () => {
    await searchRecipients({ kind: "channel" });
    expect(queries.at(-1).filter.$and).toContainEqual({
      role: { $in: ["ADMIN", "OWNER"] },
    });
  });

  test("the campaign picker's channel tab narrows in the query", async () => {
    // Narrowing the page after it arrives would show one page of mixed rows
    // with the chats removed from it.
    await searchRecipients({ kind: "telegram_chat", subKind: "channel" });
    expect(queries.at(-1).filter.$and).toContainEqual({ type: "channel" });
  });

  test("the option carries only what a picker renders", async () => {
    const page = await searchRecipients({ kind: "telegram_chat" });
    expect(Object.keys(page.options[0]).sort()).toEqual([
      "label",
      "meta",
      "value",
    ]);
  });
});

describe("paging", () => {
  test("a full page offers a cursor and a short one does not", async () => {
    const full = await searchRecipients({ kind: "contact", limit: 50 });
    expect(full.nextCursor).toEqual(expect.any(String));

    const short = await searchRecipients({ kind: "channel" });
    expect(short.nextCursor).toBeNull();
  });

  test("the cursor resumes after the last row, tie-broken by _id", async () => {
    const first = await searchRecipients({ kind: "contact", limit: 50 });
    await searchRecipients({
      kind: "contact",
      limit: 50,
      cursor: first.nextCursor,
    });

    const resume = lastConditions().find(
      (condition) =>
        Array.isArray(condition.$or) && condition.$or.some((c) => c._id),
    );
    expect(resume).toBeTruthy();
    // Sorted by the same pair the cursor is built from, or a resume would
    // skip or repeat rows.
    expect(queries.at(-1).sort).toEqual({ name: 1, _id: 1 });
  });

  test("a cursor we did not mint is ignored rather than fatal", async () => {
    await expect(
      searchRecipients({ kind: "contact", cursor: "not-base64-json" }),
    ).resolves.toMatchObject({ kind: "contact" });
  });
});

test("counts are what tell the operator to type rather than scroll", async () => {
  await expect(countRecipients(["contact", "group"])).resolves.toEqual({
    contact: 120,
    group: 1,
  });
});

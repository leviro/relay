import { describe, expect, test } from "@jest/globals";
import {
  buildGroupUpdate,
  computeCanSend,
  groupUpdatePipeline,
  identityKey,
  participantLabel,
  resolveUserIsAdmin,
  selfIdentityKeys,
} from "../src/lib/waGroupIdentity.js";

/**
 * These tests are about two claims the app makes to the operator: which groups
 * it will let them send to, and what those groups are called. Both were wrong
 * in ways nothing else would catch — a group picker that silently omits a
 * group looks like the group is gone, and a group row whose name has been
 * blanked looks like a sync problem.
 */

const SELF = {
  id: "201558250954:12@s.whatsapp.net",
  lid: "7688209621058:12@lid",
  name: "Operator",
};

describe("identityKey", () => {
  test("strips the device suffix and folds the legacy phone domain", () => {
    expect(identityKey("201558250954:12@s.whatsapp.net")).toBe(
      "201558250954@s.whatsapp.net",
    );
    expect(identityKey("201558250954@s.whatsapp.net")).toBe(
      "201558250954@s.whatsapp.net",
    );
    expect(identityKey("201558250954@c.us")).toBe(
      "201558250954@s.whatsapp.net",
    );
    expect(identityKey("7688209621058:3@lid")).toBe("7688209621058@lid");
  });

  test("assumes the phone domain only for a bare user part", () => {
    expect(identityKey("201558250954")).toBe("201558250954@s.whatsapp.net");
    expect(identityKey("7688209621058", "lid")).toBe("7688209621058@lid");
  });

  test("keeps the domain in the key, so a LID never matches a phone number", () => {
    expect(identityKey("7688209621058@lid")).not.toBe(
      identityKey("7688209621058@s.whatsapp.net"),
    );
  });

  test("rejects what does not name an account", () => {
    expect(identityKey("")).toBeNull();
    expect(identityKey("   ")).toBeNull();
    expect(identityKey("@s.whatsapp.net")).toBeNull();
    expect(identityKey(undefined)).toBeNull();
    expect(identityKey(12345)).toBeNull();
  });
});

describe("resolveUserIsAdmin", () => {
  const selfKeys = selfIdentityKeys(SELF);

  test("finds this account in a phone-number-addressed group", () => {
    // The regression: participant ids carry no device suffix, so splitting
    // them on ":" returns the whole JID and the old comparison against a
    // device-suffixed `sock.user.id` could never match.
    const participants = [
      { id: "201558250954@s.whatsapp.net", admin: "superadmin" },
      { id: "201000000000@s.whatsapp.net", admin: null },
    ];
    expect(resolveUserIsAdmin(participants, selfKeys)).toBe(true);
  });

  test("finds this account in a LID-addressed group through its own LID", () => {
    const participants = [
      { id: "7688209621058@lid", admin: "admin" },
      { id: "39964788166835@lid", admin: null },
    ];
    expect(resolveUserIsAdmin(participants, selfKeys)).toBe(true);
  });

  test("finds it through the participant's phone number when no LID is known", () => {
    // WhatsApp sends `phone_number` alongside a LID participant, which is the
    // only way home for a session whose `creds.me.lid` was never populated.
    const phoneOnly = selfIdentityKeys({ id: SELF.id });
    const participants = [
      {
        id: "7688209621058@lid",
        phoneNumber: "201558250954@s.whatsapp.net",
        admin: "admin",
      },
    ];
    expect(resolveUserIsAdmin(participants, phoneOnly)).toBe(true);
  });

  test("reports a plain member, and a group this account is not in", () => {
    const selfKeysOnly = [{ id: "201558250954@s.whatsapp.net", admin: null }];
    expect(resolveUserIsAdmin(selfKeysOnly, selfKeys)).toBe(false);
    expect(
      resolveUserIsAdmin([{ id: "201000000000@s.whatsapp.net" }], selfKeys),
    ).toBe(false);
  });

  test("does not mistake a LID for a phone number that shares its digits", () => {
    const participants = [{ id: "201558250954@lid", admin: "superadmin" }];
    expect(resolveUserIsAdmin(participants, selfKeys)).toBe(false);
  });

  test("answers null when the payload carried no participants", () => {
    // Not "false": a partial update must leave the stored verdict alone.
    expect(resolveUserIsAdmin(undefined, selfKeys)).toBeNull();
    expect(resolveUserIsAdmin(null, selfKeys)).toBeNull();
  });
});

describe("computeCanSend", () => {
  test("an announcement group accepts its admins only", () => {
    expect(computeCanSend(true, true)).toBe(true);
    expect(computeCanSend(true, false)).toBe(false);
    expect(computeCanSend(false, false)).toBe(true);
    expect(computeCanSend(false, true)).toBe(true);
  });

  test("an unknown flag reads as the permissive default", () => {
    expect(computeCanSend(undefined, undefined)).toBe(true);
    expect(computeCanSend(true, undefined)).toBe(false);
  });
});

describe("buildGroupUpdate", () => {
  const selfKeys = selfIdentityKeys(SELF);

  const fullMetadata = {
    id: "120363419983256239@g.us",
    subject: "Dhdn",
    desc: "an announcement group",
    owner: "7688209621058@lid",
    creation: 1749162742,
    size: 3,
    announce: true,
    restrict: false,
    participants: [
      { id: "7688209621058@lid", admin: "superadmin" },
      { id: "39964788166835@lid", admin: null },
      { id: "85031930351621@lid", admin: null },
    ],
  };

  test("full metadata writes every column", () => {
    const update = buildGroupUpdate(fullMetadata, selfKeys);
    expect(update.jid).toBe("120363419983256239@g.us");
    expect(update.isFullMetadata).toBe(true);
    expect(update.fields).toEqual({
      subject: "Dhdn",
      name: "Dhdn",
      description: "an announcement group",
      owner: "7688209621058@lid",
      creationTime: 1749162742,
      participantsCount: 3,
      isAnnounce: true,
      isRestrict: false,
      userIsAdmin: true,
    });
  });

  test("full metadata clears the fields it omits", () => {
    const update = buildGroupUpdate(
      { id: "1@g.us", subject: "Nameless", participants: [] },
      selfKeys,
    );
    expect(update.fields.description).toBeNull();
    expect(update.fields.owner).toBeNull();
    expect(update.fields.creationTime).toBeNull();
    expect(update.fields.isAnnounce).toBe(false);
    expect(update.fields.participantsCount).toBe(0);
  });

  test("a rename touches the name and nothing else", () => {
    // The regression: this payload used to null the owner, the creation time
    // and the participant count, and reset `isAnnounce` to false.
    const update = buildGroupUpdate(
      { id: "1@g.us", subject: "Renamed", author: "7688209621058@lid" },
      selfKeys,
    );
    expect(update.isFullMetadata).toBe(false);
    expect(update.fields).toEqual({ subject: "Renamed", name: "Renamed" });
  });

  test("a permission flip touches the flag and nothing else", () => {
    expect(
      buildGroupUpdate({ id: "1@g.us", announce: true }, selfKeys).fields,
    ).toEqual({ isAnnounce: true });
    expect(
      buildGroupUpdate({ id: "1@g.us", restrict: false }, selfKeys).fields,
    ).toEqual({ isRestrict: false });
  });

  test("a description edit, including one that clears it", () => {
    expect(
      buildGroupUpdate({ id: "1@g.us", desc: "why" }, selfKeys).fields,
    ).toEqual({ description: "why" });
    expect(
      buildGroupUpdate({ id: "1@g.us", desc: "" }, selfKeys).fields,
    ).toEqual({ description: null });
  });

  test("an update this schema stores nothing from yields no write", () => {
    // `{id, inviteCode}` and friends must not upsert a nameless row.
    expect(
      buildGroupUpdate({ id: "1@g.us", inviteCode: "abc" }, selfKeys).fields,
    ).toEqual({});
    expect(
      buildGroupUpdate({ id: "1@g.us", memberAddMode: true }, selfKeys).fields,
    ).toEqual({});
  });

  test("a payload naming no group is refused", () => {
    expect(buildGroupUpdate({}, selfKeys)).toBeNull();
    expect(buildGroupUpdate({ id: "  " }, selfKeys)).toBeNull();
    expect(buildGroupUpdate(undefined, selfKeys)).toBeNull();
  });
});

/**
 * `canSend` is derived inside MongoDB, because a partial update supplies at
 * most one of the two columns it depends on. That makes it the one rule with
 * two implementations, so it is evaluated here rather than asserted as a
 * shape: the pipeline has to agree with `computeCanSend` for every input.
 */
describe("groupUpdatePipeline", () => {
  const NOW = new Date("2026-01-01T00:00:00.000Z");

  function evaluate(expression, doc) {
    if (typeof expression === "string") {
      if (expression === "$$NOW") return NOW;
      return expression.startsWith("$") ? doc[expression.slice(1)] : expression;
    }
    if (Array.isArray(expression)) {
      return expression.map((item) => evaluate(item, doc));
    }
    if (expression && typeof expression === "object") {
      const [operator, argument] = Object.entries(expression)[0];
      if (operator === "$ifNull") {
        const [value, fallback] = evaluate(argument, doc);
        return value === undefined || value === null ? fallback : value;
      }
      if (operator === "$cond") {
        const [condition, then, otherwise] = evaluate(argument, doc);
        return condition ? then : otherwise;
      }
      throw new Error(`unsupported operator: ${operator}`);
    }
    return expression;
  }

  // A `$set` stage evaluates every expression against the stage's input, so
  // the second stage — and only the second stage — sees the first one's work.
  function run(pipeline, input) {
    let doc = input;
    for (const stage of pipeline) {
      const next = { ...doc };
      for (const [field, expression] of Object.entries(stage.$set)) {
        next[field] = evaluate(expression, doc);
      }
      doc = next;
    }
    return doc;
  }

  test("derives canSend the same way computeCanSend does", () => {
    for (const isAnnounce of [true, false, undefined]) {
      for (const userIsAdmin of [true, false, undefined]) {
        const stored = {};
        if (isAnnounce !== undefined) stored.isAnnounce = isAnnounce;
        if (userIsAdmin !== undefined) stored.userIsAdmin = userIsAdmin;
        const result = run(groupUpdatePipeline({}), stored);
        expect(result.canSend).toBe(computeCanSend(isAnnounce, userIsAdmin));
      }
    }
  });

  test("a permission flip is judged against the stored admin verdict", () => {
    const stored = { jid: "1@g.us", name: "Dhdn", userIsAdmin: true };
    const { fields } = buildGroupUpdate({ id: "1@g.us", announce: true }, null);
    const result = run(groupUpdatePipeline(fields), stored);
    expect(result.isAnnounce).toBe(true);
    expect(result.userIsAdmin).toBe(true);
    expect(result.canSend).toBe(true);
  });

  test("a rename leaves an announcement group unsendable", () => {
    // Renaming used to reset `isAnnounce` and hand back `canSend: true`,
    // offering a send WhatsApp would refuse.
    const stored = {
      jid: "1@g.us",
      name: "Dhdn",
      owner: "7688209621058@lid",
      creationTime: 1749162742,
      participantsCount: 3,
      isAnnounce: true,
      userIsAdmin: false,
      canSend: false,
    };
    const { fields } = buildGroupUpdate(
      { id: "1@g.us", subject: "Dhdn 2" },
      null,
    );
    const result = run(groupUpdatePipeline(fields), stored);
    expect(result).toMatchObject({
      name: "Dhdn 2",
      subject: "Dhdn 2",
      owner: "7688209621058@lid",
      creationTime: 1749162742,
      participantsCount: 3,
      isAnnounce: true,
      canSend: false,
    });
  });

  test("keeps createdAt and moves updatedAt", () => {
    const created = new Date("2025-06-01T00:00:00.000Z");
    const fresh = run(groupUpdatePipeline({}), {});
    expect(fresh.createdAt).toEqual(NOW);
    expect(fresh.updatedAt).toEqual(NOW);
    const existing = run(groupUpdatePipeline({}), { createdAt: created });
    expect(existing.createdAt).toEqual(created);
    expect(existing.updatedAt).toEqual(NOW);
  });
});

describe("participantLabel", () => {
  test("names the participant objects Baileys 7 reports", () => {
    // `[...participants].join()` printed "[object Object]" for each one.
    expect(participantLabel({ id: "7688209621058@lid", admin: "admin" })).toBe(
      "7688209621058@lid",
    );
    expect(participantLabel({ phoneNumber: "201558250954" })).toBe(
      "201558250954",
    );
    expect(participantLabel("201558250954@s.whatsapp.net")).toBe(
      "201558250954@s.whatsapp.net",
    );
    expect(participantLabel({})).toBe("unknown");
  });
});

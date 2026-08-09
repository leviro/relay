/**
 * Resolving a contact's phone-number and LID identities.
 *
 * The bug these cover: a filter of `endsWith("@s.whatsapp.net")` drops every
 * LID-addressed chat, and keying a document on whichever identifier arrived
 * first splits one person into two rows.
 */

import { describe, expect, test } from "@jest/globals";
import {
  contactWriteTarget,
  isIndividualJid,
  isLidJid,
  isPhoneJid,
  pushNameUpdate,
  resolveContactIdentity,
} from "../src/lib/waContactIdentity.js";

const PN = "201558250954@s.whatsapp.net";
const LID = "7688209621058@lid";

describe("isIndividualJid", () => {
  test("accepts both addressing forms", () => {
    expect(isIndividualJid(PN)).toBe(true);
    expect(isIndividualJid(LID)).toBe(true);
  });

  test("rejects groups, channels, broadcasts and the server pseudo-contact", () => {
    expect(isIndividualJid("120363403369164642@newsletter")).toBe(false);
    expect(isIndividualJid("120363@g.us")).toBe(false);
    expect(isIndividualJid("status@broadcast")).toBe(false);
    expect(isIndividualJid("0@s.whatsapp.net")).toBe(false);
    expect(isIndividualJid(undefined)).toBe(false);
  });

  test("distinguishes the two forms", () => {
    expect(isPhoneJid(PN)).toBe(true);
    expect(isPhoneJid(LID)).toBe(false);
    expect(isLidJid(LID)).toBe(true);
    expect(isLidJid(PN)).toBe(false);
  });
});

describe("resolveContactIdentity", () => {
  test("keys on the phone JID when both are present, whichever is primary", () => {
    const fromLidPrimary = resolveContactIdentity({ id: LID, phoneNumber: PN });
    const fromPnPrimary = resolveContactIdentity({ id: PN, lid: LID });

    expect(fromLidPrimary).toEqual({
      jid: PN,
      phoneJid: PN,
      lid: LID,
      phoneNumber: "201558250954",
    });
    // Both orderings must produce the same document key, or the same person
    // is stored twice.
    expect(fromPnPrimary.jid).toBe(fromLidPrimary.jid);
    expect(fromPnPrimary.lid).toBe(LID);
  });

  test("reads a message key's remoteJid/remoteJidAlt pair", () => {
    expect(
      resolveContactIdentity({
        remoteJid: LID,
        remoteJidAlt: PN,
        addressingMode: "lid",
      }),
    ).toEqual({
      jid: PN,
      phoneJid: PN,
      lid: LID,
      phoneNumber: "201558250954",
    });
  });

  test("falls back to the LID when no number is known", () => {
    expect(resolveContactIdentity({ id: LID })).toEqual({
      jid: LID,
      phoneJid: null,
      lid: LID,
      phoneNumber: null,
    });
  });

  test("accepts a bare phone number and normalizes punctuation", () => {
    expect(
      resolveContactIdentity({ id: LID, phoneNumber: "+20 155 825 0954" }),
    ).toMatchObject({ jid: PN, phoneNumber: "201558250954" });
  });

  test("returns nothing usable for an empty or unknown source", () => {
    expect(resolveContactIdentity({}).jid).toBeNull();
    expect(resolveContactIdentity().jid).toBeNull();
  });
});

describe("contactWriteTarget", () => {
  test("a payload naming only a LID patches the row the number built", () => {
    // The back door: a `picture` notification is `{id: <lid>, imgUrl}`, and
    // keying the write on that alone forked a second, nameless row.
    expect(contactWriteTarget(resolveContactIdentity({ id: LID }))).toEqual({
      filter: { $or: [{ jid: LID }, { lid: LID }] },
      rekeyTo: null,
    });
  });

  test("and never rewrites the key of the row it finds", () => {
    // Re-keying a phone-number row to a LID would undo the sync.
    expect(contactWriteTarget({ jid: LID }).rekeyTo).toBeNull();
  });

  test("a phone-number-only payload is a plain keyed write", () => {
    expect(contactWriteTarget(resolveContactIdentity({ id: PN }))).toEqual({
      filter: { jid: PN },
      rekeyTo: null,
    });
  });

  test("knowing both re-keys a LID-only row in place", () => {
    expect(
      contactWriteTarget(resolveContactIdentity({ id: LID, phoneNumber: PN })),
    ).toEqual({
      filter: { $or: [{ jid: PN }, { jid: LID }] },
      rekeyTo: PN,
    });
  });

  test("an identity naming nothing has nowhere to be written", () => {
    expect(contactWriteTarget(resolveContactIdentity({}))).toBeNull();
    expect(contactWriteTarget({})).toBeNull();
    expect(contactWriteTarget()).toBeNull();
  });
});

describe("pushNameUpdate", () => {
  /** A real inbound envelope, LID-addressed, as Baileys 7 delivers it. */
  const inbound = {
    key: {
      remoteJid: LID,
      remoteJidAlt: PN,
      fromMe: false,
      id: "A50F5C9A82DB21F4052DDEB4044C1C2B",
      addressingMode: "lid",
    },
    pushName: "Leviro",
    message: { conversation: "Hi" },
  };

  test("stores the push name against the phone-number identity", () => {
    expect(pushNameUpdate(inbound)).toEqual({
      jid: PN,
      set: { notify: "Leviro", lid: LID, phoneNumber: "201558250954" },
    });
  });

  test("never writes `name`, so a saved contact keeps its own", () => {
    expect(pushNameUpdate(inbound).set).not.toHaveProperty("name");
  });

  test("a verified business name is allowed to fill `name`", () => {
    expect(
      pushNameUpdate({ ...inbound, verifiedBizName: "Leviro" }).set,
    ).toMatchObject({ name: "Leviro", isBusiness: true, notify: "Leviro" });
  });

  test("ignores our own messages — the push name there is the operator's", () => {
    expect(
      pushNameUpdate({
        ...inbound,
        key: { ...inbound.key, fromMe: true },
        pushName: "Abdo Diab",
      }),
    ).toBeNull();
  });

  test("ignores group and channel traffic", () => {
    // The push name on a group message is the participant's, not the group's.
    expect(
      pushNameUpdate({
        ...inbound,
        key: { remoteJid: "120363@g.us", participant: PN, fromMe: false },
      }),
    ).toBeNull();
    expect(
      pushNameUpdate({
        ...inbound,
        key: { remoteJid: "120363403369164642@newsletter", fromMe: false },
      }),
    ).toBeNull();
  });

  test("ignores a message with no push name", () => {
    expect(pushNameUpdate({ ...inbound, pushName: undefined })).toBeNull();
    expect(pushNameUpdate({})).toBeNull();
  });

  test("still stores against the LID when no number came with it", () => {
    expect(
      pushNameUpdate({
        ...inbound,
        key: { remoteJid: LID, fromMe: false },
      }),
    ).toEqual({ jid: LID, set: { notify: "Leviro", lid: LID } });
  });
});

import { jest } from "@jest/globals";

/**
 * Resolving a JID to something an operator can read.
 *
 * Two bugs are encoded here. **Channels were not looked up at all**, so every
 * scheduled send to a channel rendered as an 18-digit newsletter id. And the
 * address book lost to WhatsApp's own name, so a contact the operator had saved
 * as "Ahmed" appeared under whatever `pushName` the other person had set on
 * their phone — the same person under two names in two tables.
 */

const waContactFind = jest.fn();
const waGroupFind = jest.fn();
const waChannelFind = jest.fn();
const contactFind = jest.fn();

jest.unstable_mockModule("../src/models/WaContact.js", () => ({
  WaContact: { find: waContactFind },
}));
jest.unstable_mockModule("../src/models/WaGroup.js", () => ({
  WaGroup: { find: waGroupFind },
}));
jest.unstable_mockModule("../src/models/WaChannel.js", () => ({
  WaChannel: { find: waChannelFind },
}));
jest.unstable_mockModule("../src/models/Contact.js", () => ({
  Contact: { find: contactFind },
}));

const { getRecipientNameMap, recipientPhone } = await import(
  "../src/services/recipientDirectory.js"
);

/** Every one of these queries chains `.select().lean()`. */
function selectResult(records) {
  return { select: jest.fn().mockReturnValue({ lean: () => records }) };
}

beforeEach(() => {
  jest.clearAllMocks();
  waContactFind.mockReturnValue(selectResult([]));
  waGroupFind.mockReturnValue(selectResult([]));
  waChannelFind.mockReturnValue(selectResult([]));
  contactFind.mockReturnValue(selectResult([]));
});

test("a channel resolves to its name", async () => {
  const jid = "120363417751622227@newsletter";
  waChannelFind.mockReturnValue(selectResult([{ jid, name: "Announcements" }]));

  const names = await getRecipientNameMap([jid]);

  expect(names.get(jid)).toBe("Announcements");
});

test("the address book wins over WhatsApp's own name", async () => {
  const jid = "201005095412@s.whatsapp.net";
  waContactFind.mockReturnValue(
    selectResult([{ jid, name: "Ahmad H.", notify: "أحمد 🔥" }]),
  );
  contactFind.mockReturnValue(
    selectResult([{ phoneNumber: "+201005095412", name: "Ahmed (work)" }]),
  );

  const names = await getRecipientNameMap([jid]);

  expect(names.get(jid)).toBe("Ahmed (work)");
});

test("pushName is the last resort, never a replacement for a saved name", async () => {
  const jid = "201005095412@s.whatsapp.net";
  waContactFind.mockReturnValue(selectResult([{ jid, notify: "Ahmoodz" }]));

  const names = await getRecipientNameMap([jid]);

  // Nothing better exists, so it is better than the number.
  expect(names.get(jid)).toBe("Ahmoodz");
});

test("a group falls back to its subject when it has no name", async () => {
  const jid = "120363028712345678@g.us";
  waGroupFind.mockReturnValue(selectResult([{ jid, subject: "Team" }]));

  const names = await getRecipientNameMap([jid]);

  expect(names.get(jid)).toBe("Team");
});

test("only personal chats are looked up by phone number", async () => {
  await getRecipientNameMap([
    "201005095412@s.whatsapp.net",
    "120363028712345678@g.us",
    "120363417751622227@newsletter",
  ]);

  // A group id is digits too, so without the filter the address-book query was
  // handed a list of ids that can never match a phone number.
  expect(contactFind).toHaveBeenCalledWith({
    phoneNumber: { $in: ["201005095412", "+201005095412"] },
  });
});

test("nothing is queried for an empty list", async () => {
  const names = await getRecipientNameMap([]);

  expect(names.size).toBe(0);
  expect(contactFind).not.toHaveBeenCalled();
});

test("recipientPhone is the JID's local part", () => {
  expect(recipientPhone("201005095412@s.whatsapp.net")).toBe("201005095412");
  expect(recipientPhone(null)).toBeNull();
});

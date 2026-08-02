import { Contact } from "../models/Contact.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

export function recipientPhone(jid) {
  return jid ? String(jid).split("@")[0] : null;
}

function phoneKey(value) {
  return String(value || "").replace(/\D/g, "");
}

/**
 * Resolve recipient names in three bounded queries instead of issuing one
 * regex query per queue row. WhatsApp contacts/groups take precedence over
 * the local address book.
 */
export async function getRecipientNameMap(jids) {
  const uniqueJids = [...new Set(jids.filter(Boolean).map(String))];
  const phones = [
    ...new Set(
      uniqueJids
        .filter((jid) => !jid.includes("@g.us"))
        .map(recipientPhone)
        .filter((phone) => /^\d+$/.test(phone)),
    ),
  ];
  const phoneCandidates = phones.flatMap((phone) => [phone, `+${phone}`]);

  const [waContacts, waGroups, localContacts] = await Promise.all([
    WaContact.find({ jid: { $in: uniqueJids } })
      .select("jid name")
      .lean(),
    WaGroup.find({ jid: { $in: uniqueJids } })
      .select("jid name subject")
      .lean(),
    phoneCandidates.length
      ? Contact.find({ phoneNumber: { $in: phoneCandidates } })
          .select("phoneNumber name")
          .lean()
      : [],
  ]);

  const names = new Map();
  for (const contact of waContacts) {
    if (contact.name) names.set(contact.jid, contact.name);
  }
  for (const group of waGroups) {
    const name = group.name || group.subject;
    if (name) names.set(group.jid, name);
  }

  const localNames = new Map(
    localContacts.map((contact) => [
      phoneKey(contact.phoneNumber),
      contact.name,
    ]),
  );
  for (const jid of uniqueJids) {
    if (names.has(jid)) continue;
    const localName = localNames.get(phoneKey(recipientPhone(jid)));
    if (localName) names.set(jid, localName);
  }

  return names;
}

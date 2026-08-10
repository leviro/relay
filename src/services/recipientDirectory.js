import { Contact } from "../models/Contact.js";
import { WaChannel } from "../models/WaChannel.js";
import { WaContact } from "../models/WaContact.js";
import { WaGroup } from "../models/WaGroup.js";

export function recipientPhone(jid) {
  return jid ? String(jid).split("@")[0] : null;
}

function phoneKey(value) {
  return String(value || "").replace(/\D/g, "");
}

/**
 * Resolve recipient names in four bounded queries instead of issuing one
 * regex query per queue row.
 *
 * **The address book wins.** It is the list the operator curates, so a name
 * they typed beats whatever WhatsApp happens to be reporting — a `pushName`
 * is whatever the other person set on their own phone, and using it in place
 * of a saved contact means the same person appears under two different names
 * in two different tables.
 *
 * Order: local Contact → WhatsApp's own contact name → group subject →
 * channel name → the `pushName` the envelope carried.
 *
 * Channels are in here because they were not, which is why every scheduled
 * send to a channel rendered as an 18-digit newsletter id — an identifier the
 * operator has no way to recognise.
 */
export async function getRecipientNameMap(jids) {
  const uniqueJids = [...new Set(jids.filter(Boolean).map(String))];
  // Only a personal chat is addressed by a phone number. A group, channel or
  // newsletter id happens to be digits too, so without this the address-book
  // lookup was handed a list of ids that can never match.
  const phones = [
    ...new Set(
      uniqueJids
        .filter((jid) => !jid.includes("@") || jid.endsWith("@s.whatsapp.net"))
        .map(recipientPhone)
        .filter((phone) => /^\d+$/.test(phone)),
    ),
  ];
  const phoneCandidates = phones.flatMap((phone) => [phone, `+${phone}`]);

  const [waContacts, waGroups, waChannels, localContacts] = await Promise.all([
    WaContact.find({ jid: { $in: uniqueJids } })
      .select("jid name notify")
      .lean(),
    WaGroup.find({ jid: { $in: uniqueJids } })
      .select("jid name subject")
      .lean(),
    WaChannel.find({ jid: { $in: uniqueJids } })
      .select("jid name")
      .lean(),
    phoneCandidates.length
      ? Contact.find({ phoneNumber: { $in: phoneCandidates } })
          .select("phoneNumber name")
          .lean()
      : [],
  ]);

  const names = new Map();

  // 1. The address book the operator maintains.
  const localNames = new Map(
    localContacts.map((contact) => [
      phoneKey(contact.phoneNumber),
      contact.name,
    ]),
  );
  for (const jid of uniqueJids) {
    const localName = localNames.get(phoneKey(recipientPhone(jid)));
    if (localName) names.set(jid, localName);
  }

  // 2-4. What WhatsApp itself knows, for anything the address book missed.
  for (const contact of waContacts) {
    if (contact.name && !names.has(contact.jid)) {
      names.set(contact.jid, contact.name);
    }
  }
  for (const group of waGroups) {
    const name = group.name || group.subject;
    if (name && !names.has(group.jid)) names.set(group.jid, name);
  }
  for (const channel of waChannels) {
    if (channel.name && !names.has(channel.jid)) {
      names.set(channel.jid, channel.name);
    }
  }
  // 5. `pushName` last: it is whatever the other person set on their phone,
  // and it travels on the message rather than being anybody's decision here.
  for (const contact of waContacts) {
    if (contact.notify && !names.has(contact.jid)) {
      names.set(contact.jid, contact.notify);
    }
  }

  return names;
}

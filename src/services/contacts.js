/**
 * Contacts Service
 *
 * The operator's own address book — the Contact and ContactGroup models —
 * as opposed to the WhatsApp directory mirrored into WaContact/WaGroup.
 */

import {
  CONTACT_PROJECTION,
  toContactDto,
  toContactDtoList,
  toContactGroupDto,
  toContactGroupDtoList,
} from "../dto/index.js";
import { normalizeJid } from "../lib/jid.js";
import { Contact } from "../models/Contact.js";
import { ContactGroup } from "../models/ContactGroup.js";

// ──────────────────────────────────────────────────────────────
// Local Contacts
// ──────────────────────────────────────────────────────────────

/**
 * One page of the local address book, plus the total number of matches so the
 * contacts page can paginate instead of fetching everything.
 *
 * @param {{search?: string, limit?: number, offset?: number}} [options]
 * @returns {Promise<{contacts: object[], total: number}>}
 */
export async function getContacts({ search, limit = 100, offset = 0 } = {}) {
  const filter = search
    ? {
        $or: [
          { name: { $regex: escapeRegex(search), $options: "i" } },
          { phoneNumber: { $regex: escapeRegex(search), $options: "i" } },
        ],
      }
    : {};
  const [docs, total] = await Promise.all([
    Contact.find(filter, CONTACT_PROJECTION)
      .sort({ createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    Contact.countDocuments(filter),
  ]);
  return { contacts: toContactDtoList(docs), total };
}

/**
 * A user-supplied search term is interpolated into a regex, so metacharacters
 * have to be neutralised — otherwise `(` throws and `.*.*.*` is a cheap way to
 * pin a CPU.
 *
 * @param {string} value
 * @returns {string}
 */
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function getContact(id) {
  const doc = await Contact.findById(id, CONTACT_PROJECTION).lean();
  return toContactDto(doc);
}

/**
 * Internal read that keeps every stored field, for code that updates a contact
 * rather than rendering it.
 *
 * @param {string} id
 * @returns {Promise<object|null>}
 */
async function getContactRecord(id) {
  return Contact.findById(id).lean();
}

export async function createContact({ name, phone_number, notes = "" }) {
  if (
    typeof name !== "string" ||
    typeof phone_number !== "string" ||
    !name ||
    !phone_number
  ) {
    throw new Error("Name and phone number are required");
  }
  const existing = await Contact.exists({ phoneNumber: phone_number });
  if (existing)
    throw new Error("Contact with this phone number already exists");
  const doc = await Contact.create({ name, phoneNumber: phone_number, notes });
  return toContactDto(doc.toObject());
}

export async function updateContact(id, { name, phone_number, notes }) {
  if (typeof id !== "string" || !id) throw new Error("Contact not found");
  const contact = await getContactRecord(id);
  if (!contact) throw new Error("Contact not found");
  if (
    typeof phone_number === "string" &&
    phone_number &&
    phone_number !== contact.phoneNumber
  ) {
    const taken = await Contact.exists({
      phoneNumber: phone_number,
      _id: { $ne: id },
    });
    if (taken)
      throw new Error("Phone number already in use by another contact");
  }
  await Contact.updateOne(
    { _id: id },
    {
      name: typeof name === "string" && name ? name : contact.name,
      phoneNumber:
        typeof phone_number === "string" && phone_number
          ? phone_number
          : contact.phoneNumber,
      notes: typeof notes === "string" ? notes : contact.notes,
    },
  );
  return getContact(id);
}

export async function deleteContact(id) {
  await Contact.deleteOne({ _id: id });
  // Also remove from all groups
  await ContactGroup.updateMany({}, { $pull: { members: id } });
  return true;
}

/**
 * validated: 0=not validated, 1=on WA, 2=not on WA, 3=invalid format
 */
export async function validateContact(id) {
  const contact = await getContactRecord(id);
  if (!contact) throw new Error("Contact not found");
  const jid = normalizeJid(contact.phoneNumber);
  if (!jid) {
    await Contact.updateOne({ _id: id }, { validated: 3 });
    return { id, exists: false, invalid: true };
  }
  const { isOnWhatsApp } = await import("./whatsapp.js");
  const result = await isOnWhatsApp(jid);
  const status = result ? 1 : 2;
  await Contact.updateOne({ _id: id }, { validated: status });
  return { id, exists: !!result };
}

/**
 * The ids the validation queue should look up next.
 *
 * Bounded on purpose. This replaced a `batchValidateContacts()` that read
 * every unvalidated contact into memory and then walked them serially with a
 * 500 ms sleep between WhatsApp lookups — which, on an account that had just
 * imported ten thousand numbers, was a request held open for over an hour. The
 * work belongs on the worker, one job per contact, which is what
 * `contactValidationProcessor` does; this only says which ones.
 *
 * @param {number} [limit]
 * @returns {Promise<string[]>}
 */
export async function getUnvalidatedContactIds(limit = 1000) {
  const contacts = await Contact.find({ validated: 0 })
    .select("_id")
    .limit(limit)
    .lean();
  return contacts.map((contact) => contact._id.toString());
}

// ──────────────────────────────────────────────────────────────
// Local Groups
// ──────────────────────────────────────────────────────────────

/**
 * Contact groups with their member counts.
 *
 * The count is computed by MongoDB rather than by populating every member and
 * reading `.length` — the list view never renders the members themselves.
 *
 * @returns {Promise<object[]>}
 */
export async function getGroups() {
  const groups = await ContactGroup.aggregate([
    { $sort: { createdAt: -1 } },
    {
      $project: {
        name: 1,
        createdAt: 1,
        updatedAt: 1,
        memberCount: { $size: { $ifNull: ["$members", []] } },
      },
    },
  ]);
  return toContactGroupDtoList(groups);
}

export async function createGroup(name) {
  const doc = await ContactGroup.create({ name, members: [] });
  return toContactGroupDto(doc.toObject());
}

export async function deleteGroup(id) {
  await ContactGroup.deleteOne({ _id: id });
  return true;
}

export async function getGroupMembers(groupId) {
  const group = await ContactGroup.findById(groupId)
    .populate({ path: "members", select: CONTACT_PROJECTION })
    .lean();
  return toContactDtoList(group?.members);
}

export async function addGroupMembers(groupId, contactIds) {
  await ContactGroup.updateOne(
    { _id: groupId },
    { $addToSet: { members: { $each: contactIds } } },
  );
}

export async function removeGroupMember(groupId, contactId) {
  await ContactGroup.updateOne(
    { _id: groupId },
    { $pull: { members: contactId } },
  );
}

export async function getGroupContactPhones(groupId) {
  const group = await ContactGroup.findById(groupId)
    .populate({ path: "members", select: { name: 1, phoneNumber: 1 } })
    .lean();
  return (group?.members || []).map((c) => ({
    id: c._id.toString(),
    phone_number: c.phoneNumber,
    name: c.name,
  }));
}

// ──────────────────────────────────────────────────────────────
// Import
// ──────────────────────────────────────────────────────────────

export async function importContactsFromFile(filePath) {
  const { parseContactsFile, deleteFile } = await import("./fileParser.js");
  try {
    const parseResult = await parseContactsFile(filePath);
    const result = {
      inserted: 0,
      skipped: 0,
      invalidFormat: parseResult.errors.length,
      errors: parseResult.errors,
      insertedIds: [],
    };

    // One lookup for the whole file instead of one per row: a 1,000-row import
    // used to issue 1,000 round trips before writing anything.
    const incomingPhones = parseResult.contacts.map((c) => c.phone_number);
    const existing = await Contact.find(
      { phoneNumber: { $in: incomingPhones } },
      { phoneNumber: 1 },
    ).lean();
    const known = new Set(existing.map((c) => c.phoneNumber));

    const toInsert = [];
    for (const contact of parseResult.contacts) {
      // `known` also absorbs duplicates within the uploaded file itself.
      if (known.has(contact.phone_number)) {
        result.skipped++;
        continue;
      }
      known.add(contact.phone_number);
      toInsert.push({
        name: contact.name,
        phoneNumber: contact.phone_number,
        notes: contact.notes || "",
      });
    }

    if (toInsert.length > 0) {
      // `ordered: false` lets a single bad row fail without aborting the rest.
      const inserted = await Contact.insertMany(toInsert, {
        ordered: false,
      }).catch((error) => {
        for (const writeError of error?.writeErrors || []) {
          result.errors.push({
            name: writeError?.err?.op?.name ?? "unknown",
            error: writeError?.err?.errmsg ?? "Failed to insert contact",
          });
        }
        return error?.insertedDocs || [];
      });
      result.inserted = inserted.length;
      result.insertedIds = inserted.map((doc) => doc._id.toString());
    }

    deleteFile(filePath);
    return result;
  } catch (error) {
    deleteFile(filePath);
    throw error;
  }
}

export default {
  getContacts,
  getContact,
  createContact,
  updateContact,
  deleteContact,
  validateContact,
  getUnvalidatedContactIds,
  getGroups,
  createGroup,
  deleteGroup,
  getGroupMembers,
  addGroupMembers,
  removeGroupMember,
  getGroupContactPhones,
  importContactsFromFile,
};

/**
 * Contacts Service — MongoDB edition
 * Replaces local_contacts + local_groups SQLite tables with Contact & ContactGroup models
 */

import fs from "node:fs";
import { normalizeJid } from "../lib/jid.js";
import { createLogger } from "../lib/logger.js";
import { Contact } from "../models/Contact.js";
import { ContactGroup } from "../models/ContactGroup.js";

const logger = createLogger("contacts-service");

// ──────────────────────────────────────────────────────────────
// Local Contacts
// ──────────────────────────────────────────────────────────────

export async function getContacts({ search, limit = 100, offset = 0 } = {}) {
  const filter = search
    ? {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { phoneNumber: { $regex: search, $options: "i" } },
        ],
      }
    : {};
  return Contact.find(filter)
    .sort({ createdAt: -1 })
    .skip(offset)
    .limit(limit)
    .lean();
}

export async function getContact(id) {
  return Contact.findById(id).lean();
}

export async function createContact({ name, phone_number, notes = "" }) {
  if (!name || !phone_number)
    throw new Error("Name and phone number are required");
  const existing = await Contact.findOne({ phoneNumber: phone_number }).lean();
  if (existing)
    throw new Error("Contact with this phone number already exists");
  const doc = await Contact.create({ name, phoneNumber: phone_number, notes });
  return { id: doc._id.toString(), name, phone_number, notes };
}

export async function updateContact(id, { name, phone_number, notes }) {
  const contact = await getContact(id);
  if (!contact) throw new Error("Contact not found");
  if (phone_number && phone_number !== contact.phoneNumber) {
    const taken = await Contact.findOne({
      phoneNumber: phone_number,
      _id: { $ne: id },
    }).lean();
    if (taken)
      throw new Error("Phone number already in use by another contact");
  }
  await Contact.updateOne(
    { _id: id },
    {
      name: name || contact.name,
      phoneNumber: phone_number || contact.phoneNumber,
      notes: notes !== undefined ? notes : contact.notes,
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
  const contact = await getContact(id);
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

export async function batchValidateContacts() {
  const { isOnWhatsApp } = await import("./whatsapp.js");
  const contacts = await Contact.find({ validated: 0 }).lean();
  let onWhatsApp = 0,
    notOnWhatsApp = 0,
    invalidNumbers = 0;
  for (const contact of contacts) {
    try {
      const jid = normalizeJid(contact.phoneNumber);
      if (!jid) {
        await Contact.updateOne({ _id: contact._id }, { validated: 3 });
        invalidNumbers++;
        continue;
      }
      const result = await isOnWhatsApp(jid);
      const status = result ? 1 : 2;
      await Contact.updateOne({ _id: contact._id }, { validated: status });
      if (result) onWhatsApp++;
      else notOnWhatsApp++;
    } catch (e) {
      logger.error(`Failed to validate contact ${contact._id}:`, e);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { onWhatsApp, notOnWhatsApp, invalidNumbers };
}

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

export async function getGroups() {
  const groups = await ContactGroup.find()
    .sort({ createdAt: -1 })
    .populate("members", "name phoneNumber")
    .lean();
  return groups.map((g) => ({
    ...g,
    id: g._id.toString(),
    member_count: g.members?.length || 0,
  }));
}

export async function createGroup(name) {
  const doc = await ContactGroup.create({ name, members: [] });
  return { id: doc._id.toString(), name };
}

export async function deleteGroup(id) {
  await ContactGroup.deleteOne({ _id: id });
  return true;
}

export async function getGroupMembers(groupId) {
  const group = await ContactGroup.findById(groupId).populate("members").lean();
  return (group?.members || []).map((c) => ({
    ...c,
    id: c._id.toString(),
    phone_number: c.phoneNumber,
  }));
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
    .populate("members", "name phoneNumber")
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

    for (const contact of parseResult.contacts) {
      const existing = await Contact.findOne({
        phoneNumber: contact.phone_number,
      }).lean();
      if (existing) {
        result.skipped++;
      } else {
        try {
          const doc = await Contact.create({
            name: contact.name,
            phoneNumber: contact.phone_number,
            notes: contact.notes || "",
          });
          result.inserted++;
          result.insertedIds.push(doc._id.toString());
        } catch (e) {
          result.errors.push({ name: contact.name, error: e.message });
        }
      }
    }

    deleteFile(filePath);
    return result;
  } catch (error) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      /* ignore */
    }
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
  batchValidateContacts,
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

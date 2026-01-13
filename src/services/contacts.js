/**
 * Contacts Service
 *
 * Manages local contacts, groups, and import logic
 */

import { getDb } from "../database/index.js";
import { createLogger } from "../lib/logger.js";
import { isOnWhatsApp, normalizeJid } from "./whatsapp.js";
import xlsx from "xlsx";
import fs from "fs";

const logger = createLogger("contacts-service");

/**
 * Get contacts with optional filters
 */
export function getContacts({ search, limit = 100, offset = 0 } = {}) {
  const db = getDb();
  let query = "SELECT * FROM local_contacts";
  const params = [];

  if (search) {
    query += " WHERE name LIKE ? OR phone_number LIKE ?";
    params.push(`%${search}%`, `%${search}%`);
  }

  query += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  return db.prepare(query).all(...params);
}

/**
 * Get a single contact by ID
 */
export function getContact(id) {
  const db = getDb();
  return db.prepare("SELECT * FROM local_contacts WHERE id = ?").get(id);
}

/**
 * Create a new contact
 */
export function createContact({ name, phone_number, notes = "" }) {
  const db = getDb();

  // Basic validation
  if (!name || !phone_number) {
    throw new Error("Name and phone number are required");
  }

  // Check if exists
  const existing = db
    .prepare("SELECT id FROM local_contacts WHERE phone_number = ?")
    .get(phone_number);
  if (existing) {
    throw new Error("Contact with this phone number already exists");
  }

  const result = db
    .prepare(
      "INSERT INTO local_contacts (name, phone_number, notes) VALUES (?, ?, ?)"
    )
    .run(name, phone_number, notes);

  return { id: result.lastInsertRowid, name, phone_number, notes };
}

/**
 * Update a contact
 */
export function updateContact(id, { name, phone_number, notes }) {
  const db = getDb();
  const contact = getContact(id);

  if (!contact) {
    throw new Error("Contact not found");
  }

  // Check unique phone if changed
  if (phone_number && phone_number !== contact.phone_number) {
    const existing = db
      .prepare("SELECT id FROM local_contacts WHERE phone_number = ?")
      .get(phone_number);
    if (existing) {
      throw new Error("Phone number already in use by another contact");
    }
  }

  db.prepare(
    "UPDATE local_contacts SET name = ?, phone_number = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
  ).run(
    name || contact.name,
    phone_number || contact.phone_number,
    notes !== undefined ? notes : contact.notes,
    id
  );

  return getContact(id);
}

/**
 * Delete a contact
 */
export function deleteContact(id) {
  const db = getDb();
  db.prepare("DELETE FROM local_contacts WHERE id = ?").run(id);
  return true;
}

/**
 * Validate contact on WhatsApp
 */
export async function validateContact(id) {
  const db = getDb();
  const contact = getContact(id);
  if (!contact) throw new Error("Contact not found");

  const jid = normalizeJid(contact.phone_number);
  if (!jid) {
    throw new Error("Invalid phone number format");
  }

  const result = await isOnWhatsApp(jid);
  const status = result ? 1 : 2; // 1: valid, 2: invalid

  db.prepare("UPDATE local_contacts SET validated = ? WHERE id = ?").run(
    status,
    id
  );

  return { id, exists: !!result };
}

/**
 * Batch validate all contacts that are not yet validated
 */
export async function batchValidateContacts() {
  const db = getDb();
  const contacts = db
    .prepare("SELECT * FROM local_contacts WHERE validated = 0")
    .all();

  let onWhatsApp = 0;
  let notOnWhatsApp = 0;

  for (const contact of contacts) {
    try {
      const jid = normalizeJid(contact.phone_number);
      if (jid) {
        const result = await isOnWhatsApp(jid);
        const status = result ? 1 : 2;
        db.prepare("UPDATE local_contacts SET validated = ? WHERE id = ?").run(
          status,
          contact.id
        );
        if (result) onWhatsApp++;
        else notOnWhatsApp++;
      }
    } catch (e) {
      logger.error(`Failed to validate contact ${contact.id}:`, e);
    }
    // Rate limit slightly
    await new Promise((r) => setTimeout(r, 500));
  }

  return { onWhatsApp, notOnWhatsApp };
}

// ==========================
// Groups Management
// ==========================

export function getGroups() {
  const db = getDb();
  const groups = db
    .prepare(
      `
    SELECT g.*, COUNT(gm.contact_id) as member_count 
    FROM local_groups g
    LEFT JOIN local_group_members gm ON g.id = gm.group_id
    GROUP BY g.id
    ORDER BY g.created_at DESC
  `
    )
    .all();
  return groups;
}

export function createGroup(name) {
  const db = getDb();
  const result = db
    .prepare("INSERT INTO local_groups (name) VALUES (?)")
    .run(name);
  return { id: result.lastInsertRowid, name };
}

export function deleteGroup(id) {
  const db = getDb();
  db.prepare("DELETE FROM local_groups WHERE id = ?").run(id);
  return true;
}

export function getGroupMembers(groupId) {
  const db = getDb();
  return db
    .prepare(
      `
    SELECT c.* 
    FROM local_contacts c
    JOIN local_group_members gm ON c.id = gm.contact_id
    WHERE gm.group_id = ?
  `
    )
    .all(groupId);
}

export function addGroupMembers(groupId, contactIds) {
  const db = getDb();
  const stmt = db.prepare(
    "INSERT OR IGNORE INTO local_group_members (group_id, contact_id) VALUES (?, ?)"
  );

  db.transaction(() => {
    for (const contactId of contactIds) {
      stmt.run(groupId, contactId);
    }
  })();
}

export function removeGroupMember(groupId, contactId) {
  const db = getDb();
  db.prepare(
    "DELETE FROM local_group_members WHERE group_id = ? AND contact_id = ?"
  ).run(groupId, contactId);
}

/**
 * Get phone numbers of all contacts in a group
 * @param {number} groupId - Group ID
 * @returns {Array} Array of contacts with phone_number
 */
export function getGroupContactPhones(groupId) {
  const db = getDb();
  return db
    .prepare(
      `
    SELECT c.id, c.phone_number, c.name
    FROM local_contacts c
    JOIN local_group_members gm ON c.id = gm.contact_id
    WHERE gm.group_id = ?
  `
    )
    .all(groupId);
}

// ==========================
// Import Logic
// ==========================

export function importContactsFromFile(filePath) {
  const db = getDb();
  const workbook = xlsx.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const rows = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

  const result = {
    inserted: 0,
    skipped: 0,
    invalidFormat: 0,
    errors: [],
  };

  const insertStmt = db.prepare(
    "INSERT INTO local_contacts (name, phone_number, notes) VALUES (?, ?, ?)"
  );
  const checkStmt = db.prepare(
    "SELECT id FROM local_contacts WHERE phone_number = ?"
  );

  db.transaction(() => {
    rows.forEach((row, index) => {
      // Normalize keys to lowercase for flexible matching
      const cleanRow = {};
      Object.keys(row).forEach(
        (k) => (cleanRow[k.toLowerCase().trim()] = row[k])
      );

      const name = cleanRow["name"] || cleanRow["full name"];
      let phone =
        cleanRow["phone"] || cleanRow["mobile"] || cleanRow["phone number"];
      const notes = cleanRow["notes"] || cleanRow["note"] || "";

      if (!name || !phone) {
        result.invalidFormat++;
        result.errors.push({ row: index + 2, reason: "Missing name or phone" });
        return;
      }

      // Basic cleanup of phone
      phone = String(phone).replace(/[^0-9]/g, "");

      if (phone.length < 10) {
        result.invalidFormat++;
        result.errors.push({ name, error: "Invalid phone length" });
        return;
      }

      const existing = checkStmt.get(phone);
      if (existing) {
        result.skipped++;
      } else {
        try {
          insertStmt.run(name, phone, notes);
          result.inserted++;
        } catch (e) {
          result.errors.push({ name, error: e.message });
        }
      }
    });
  })();

  // Cleanup file
  try {
    fs.unlinkSync(filePath);
  } catch (e) {
    logger.warn("Failed to delete temp upload file:", e);
  }

  return result;
}

export default {
  getContacts,
  getContact,
  createContact,
  updateContact,
  deleteContact,
  validateContact,
  batchValidateContacts,
  getGroups,
  createGroup,
  deleteGroup,
  getGroupMembers,
  addGroupMembers,
  removeGroupMember,
  getGroupContactPhones,
  importContactsFromFile,
};

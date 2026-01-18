/**
 * Contacts Controller
 *
 * Handles contact management requests
 */

import contactsService from "../services/contacts.js";
import whatsappService from "../services/whatsapp.js";
import { createLogger } from "../lib/logger.js";
import { cleanupFile } from "../lib/fileCleanup.js";

const logger = createLogger("contacts-controller");

export const renderContactsPage = async (req, res) => {
  try {
    const contacts = contactsService.getContacts({ limit: 1000 }); // Show all for now
    const groups = contactsService.getGroups();

    res.render("contacts/index", {
      title: "Contacts Manager",
      contacts,
      groups,
      user: req.user,
      path: "/contacts", // For active menu highlighting
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering contacts page");
    res.status(500).render("error", {
      message: "Failed to load contacts",
      error: process.env.NODE_ENV === "development" ? error : {},
    });
  }
};

export const create = async (req, res) => {
  // Check if this is a JSON request
  const isJsonRequest =
    req.xhr ||
    req.headers.accept?.includes("json") ||
    req.headers["content-type"]?.includes("application/json");

  try {
    const { name, phone_number, notes } = req.body;
    const contact = contactsService.createContact({
      name,
      phone_number,
      notes,
    });

    if (isJsonRequest) {
      return res.json({ success: true, data: contact });
    }
    res.redirect("/contacts");
  } catch (error) {
    logger.error({ err: error }, "Error creating contact");
    if (isJsonRequest) {
      return res.status(400).json({ success: false, error: error.message });
    }
    res.status(400).send(error.message);
  }
};

export const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone_number, notes } = req.body;

    const contact = contactsService.updateContact(id, {
      name,
      phone_number,
      notes,
    });

    res.json({ success: true, data: contact });
  } catch (error) {
    logger.error({ err: error }, "Error updating contact");
    res.status(400).json({ success: false, error: error.message });
  }
};

export const remove = async (req, res) => {
  try {
    const { id } = req.params;
    contactsService.deleteContact(id);
    res.json({ success: true });
  } catch (error) {
    logger.error({ err: error }, "Error deleting contact");
    res.status(500).json({ success: false, error: error.message });
  }
};

// ==========================
// Validation & Utils
// ==========================

export const validateSingle = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await contactsService.validateContact(id);
    res.json({ success: true, data: result });
  } catch (error) {
    logger.error({ err: error }, "Error validating contact");
    res.status(400).json({ success: false, error: error.message });
  }
};

export const validateBatch = async (req, res) => {
  try {
    const result = await contactsService.batchValidateContacts();
    res.json({ success: true, data: result });
  } catch (error) {
    logger.error({ err: error }, "Error in batch validation");
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getChannels = async (req, res) => {
  try {
    const channels = await whatsappService.getChannels();
    res.json({ success: true, data: { channels } });
  } catch (error) {
    logger.error({ err: error }, "Error fetching channels");
    res.status(500).json({ success: false, error: "Failed to fetch channels" });
  }
};

// ==========================
// File Upload
// ==========================

export const upload = async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!req.file) {
      return res
        .status(400)
        .json({ success: false, error: "No file uploaded" });
    }

    const result = await contactsService.importContactsFromFile(filePath);
    res.json({ success: true, data: result });
  } catch (error) {
    logger.error({ err: error }, "Error uploading contacts");
    res.status(500).json({ success: false, error: error.message });
  } finally {
    // Always cleanup the uploaded file after processing
    if (filePath) {
      cleanupFile(filePath);
    }
  }
};

// ==========================
// Groups Management
// ==========================

export const createGroup = async (req, res) => {
  try {
    const { name } = req.body;
    const group = contactsService.createGroup(name);
    res.json({ success: true, data: group });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
};

export const deleteGroup = async (req, res) => {
  try {
    const { id } = req.params;
    contactsService.deleteGroup(id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getGroupMembers = async (req, res) => {
  try {
    const { id } = req.params;
    const members = contactsService.getGroupMembers(id);
    res.json({ success: true, data: { members } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const addMembers = async (req, res) => {
  try {
    const { id } = req.params;
    const { contactIds } = req.body;

    if (!Array.isArray(contactIds)) {
      throw new Error("contactIds must be an array");
    }

    contactsService.addGroupMembers(id, contactIds);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
};

export const removeMember = async (req, res) => {
  try {
    const { id, contactId } = req.params;
    contactsService.removeGroupMember(id, contactId);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

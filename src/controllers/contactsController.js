/**
 * Contacts Controller — async edition
 * All contactsService calls are now async (MongoDB)
 */

import contactsService from "../services/contacts.js";
import whatsappService from "../services/whatsapp.js";
import { createLogger } from "../lib/logger.js";
import { cleanupFile } from "../lib/fileCleanup.js";

const logger = createLogger("contacts-controller");

export const renderContactsPage = async (req, res) => {
  try {
    const contacts = await contactsService.getContacts({ limit: 1000 });
    const groups = await contactsService.getGroups();
    res.render("contacts/index", {
      title: "Contacts Manager",
      contacts,
      groups,
      user: req.user,
      path: "/contacts",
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
  const isJsonRequest =
    req.xhr ||
    req.headers.accept?.includes("json") ||
    req.headers["content-type"]?.includes("application/json");
  try {
    const { name, phone_number, notes } = req.body;
    const contact = await contactsService.createContact({
      name,
      phone_number,
      notes,
    });
    if (isJsonRequest) return res.json({ success: true, data: contact });
    res.redirect("/contacts");
  } catch (error) {
    logger.error({ err: error }, "Error creating contact");
    if (isJsonRequest)
      return res.status(400).json({ success: false, error: error.message });
    res.status(400).send(error.message);
  }
};

export const update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone_number, notes } = req.body;
    const contact = await contactsService.updateContact(id, {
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
    await contactsService.deleteContact(req.params.id);
    res.json({ success: true });
  } catch (error) {
    logger.error({ err: error }, "Error deleting contact");
    res.status(500).json({ success: false, error: error.message });
  }
};

export const validateSingle = async (req, res) => {
  try {
    const result = await contactsService.validateContact(req.params.id);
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

export const upload = async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!req.file)
      return res
        .status(400)
        .json({ success: false, error: "No file uploaded" });
    const result = await contactsService.importContactsFromFile(filePath);
    res.json({ success: true, data: result });
  } catch (error) {
    logger.error({ err: error }, "Error uploading contacts");
    res.status(500).json({ success: false, error: error.message });
  } finally {
    if (filePath) cleanupFile(filePath);
  }
};

export const createGroup = async (req, res) => {
  try {
    const group = await contactsService.createGroup(req.body.name);
    res.json({ success: true, data: group });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
};

export const deleteGroup = async (req, res) => {
  try {
    await contactsService.deleteGroup(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getGroupMembers = async (req, res) => {
  try {
    const members = await contactsService.getGroupMembers(req.params.id);
    res.json({ success: true, data: { members } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const addMembers = async (req, res) => {
  try {
    const { contactIds } = req.body;
    if (!Array.isArray(contactIds))
      throw new Error("contactIds must be an array");
    await contactsService.addGroupMembers(req.params.id, contactIds);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
};

export const removeMember = async (req, res) => {
  try {
    await contactsService.removeGroupMember(
      req.params.id,
      req.params.contactId,
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

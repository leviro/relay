/**
 * Contacts Controller — async edition
 * All contactsService calls are now async (MongoDB)
 */

import { toUserDto } from "../dto/index.js";
import { COMMANDS } from "../events/channels.js";
import { cleanupFile } from "../lib/fileCleanup.js";
import { createLogger } from "../lib/logger.js";
import {
  addWorkerCommand,
  getContactValidationStatus,
} from "../queues/commandQueue.js";
import contactsService from "../services/contacts.js";
import { getChannels as getWaChannels } from "../services/waDirectory.js";

const logger = createLogger("contacts-controller");

export const renderContactsPage = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 500, 1), 1000);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const [{ contacts, total }, groups] = await Promise.all([
      contactsService.getContacts({ search: req.query.search, limit, offset }),
      contactsService.getGroups(),
    ]);
    res.json({
      success: true,
      data: {
        contacts,
        total,
        limit,
        offset,
        groups,
        user: toUserDto(req.user),
        path: "/contacts",
      },
    });
  } catch (error) {
    logger.error({ err: error }, "Error rendering contacts page");
    res.status(500).json({ success: false, error: "Failed to load contacts" });
  }
};

export const create = async (req, res) => {
  try {
    const { name, phone_number, notes } = req.body;
    const contact = await contactsService.createContact({
      name,
      phone_number,
      notes,
    });
    return res.json({ success: true, data: contact });
  } catch (error) {
    logger.error({ err: error }, "Error creating contact");
    return res.status(400).json({ success: false, error: error.message });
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

async function queueContactValidation(contactIds, res) {
  const uniqueIds = [
    ...new Set(contactIds.filter((id) => typeof id === "string" && id)),
  ].slice(0, 1000);
  if (uniqueIds.length === 0) {
    return res
      .status(400)
      .json({ success: false, error: "No contact IDs provided" });
  }
  const job = await addWorkerCommand(COMMANDS.VALIDATE_CONTACTS, {
    contactIds: uniqueIds,
  });
  return res.status(202).json({
    success: true,
    data: { jobId: job.id, total: uniqueIds.length },
    message: "Contact validation queued",
  });
}

/**
 * GET /contacts/validation-status — is a run in flight, and how far along?
 *
 * The page polls this while a run is active and asks once on mount, so a
 * reload or a dropped socket no longer loses the run.
 */
export const validationStatus = async (_req, res) => {
  const status = await getContactValidationStatus();
  return res.json({ success: true, data: status });
};

export const validateSingle = async (req, res) => {
  try {
    return await queueContactValidation([req.params.id], res);
  } catch (error) {
    logger.error({ err: error }, "Error queueing contact validation");
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const validateBatch = async (_req, res) => {
  try {
    const contactIds = await contactsService.getUnvalidatedContactIds();
    if (contactIds.length === 0) {
      return res.json({
        success: true,
        data: { jobId: null, total: 0 },
        message: "No contacts need validation",
      });
    }
    return await queueContactValidation(contactIds, res);
  } catch (error) {
    logger.error({ err: error }, "Error queueing batch validation");
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const validateSelected = async (req, res) => {
  try {
    return await queueContactValidation(req.body.contactIds || [], res);
  } catch (error) {
    logger.error({ err: error }, "Error queueing selected contacts");
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const getChannels = async (_req, res) => {
  try {
    const channels = await getWaChannels();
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

/**
 * Audit Log Viewer — Page Controller
 */

import { AuditLog } from "../models/AuditLog.js";
import { createLogger } from "../lib/logger.js";
import { sendError } from "../lib/responseHelpers.js";

const logger = createLogger("audit-controller");

export async function showAuditLog(req, res) {
  try {
    const {
      page = 1,
      category = "",
      result = "",
      user = "",
      q = "",
    } = req.query;

    const limit = 50;
    const skip = (parseInt(page) - 1) * limit;

    const filter = {};
    if (category) filter.category = category;
    if (result) filter.result = result;
    if (user) filter.user = { $regex: user, $options: "i" };
    if (q)
      filter.$or = [
        { action: { $regex: q, $options: "i" } },
        { url: { $regex: q, $options: "i" } },
        { details: { $regex: q, $options: "i" } },
      ];

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.render("dashboard/audit", {
      title: "Audit Log — WhatsApp Scheduler",
      layout: "layouts/layout",
      user: req.user,
      logs,
      total,
      pages: Math.ceil(total / limit),
      currentPage: parseInt(page),
      filters: { category, result, user, q },
      categories: [
        "auth",
        "compose",
        "campaign",
        "template",
        "contacts",
        "settings",
        "queue",
        "worker",
        "system",
      ],
    });
  } catch (err) {
    logger.error({ err }, "showAuditLog error");
    return sendError(res, err.message, 500);
  }
}

/** GET /api/v1/audit (JSON) — for programmatic access */
export async function getAuditLogs(req, res) {
  try {
    const { page = 1, limit = 20, category, result, user } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (result) filter.result = result;
    if (user) filter.user = new RegExp(user, "i");

    const logs = await AuditLog.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .lean();

    res.json({
      success: true,
      data: { logs, total: await AuditLog.countDocuments(filter) },
    });
  } catch (err) {
    return res.json({ success: false, message: err.message });
  }
}

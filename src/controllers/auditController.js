/**
 * Audit Log Viewer — Page Controller
 */

import { AUDIT_PROJECTION, toAuditDtoList } from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import { sendError } from "../lib/responseHelpers.js";
import { AuditLog } from "../models/AuditLog.js";

const logger = createLogger("audit-controller");

const AUDIT_CATEGORIES = [
  "auth",
  "compose",
  "campaign",
  "template",
  "contacts",
  "settings",
  "queue",
  "worker",
  "system",
];

/**
 * Filter values come straight from the query string and are interpolated into
 * regexes, so metacharacters have to be neutralised first.
 *
 * @param {string} value
 * @returns {string}
 */
function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
    const skip = (parseInt(page, 10) - 1) * limit;

    const filter = {};
    if (typeof category === "string" && category) filter.category = category;
    if (typeof result === "string" && result) filter.result = result;
    if (typeof user === "string" && user) {
      filter.user = { $regex: escapeRegex(user), $options: "i" };
    }
    if (typeof q === "string" && q) {
      const term = escapeRegex(q);
      filter.$or = [
        { action: { $regex: term, $options: "i" } },
        { url: { $regex: term, $options: "i" } },
      ];
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter, AUDIT_PROJECTION)
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        user: req.user,
        logs: toAuditDtoList(logs),
        total,
        pages: Math.ceil(total / limit),
        currentPage: parseInt(page, 10),
        filters: { category, result, user, q },
        categories: AUDIT_CATEGORIES,
      },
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
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const filter = {};
    if (typeof category === "string" && category) filter.category = category;
    if (typeof result === "string" && result) filter.result = result;
    if (typeof user === "string" && user) {
      filter.user = new RegExp(escapeRegex(user), "i");
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter, AUDIT_PROJECTION)
        .sort({ timestamp: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: { logs: toAuditDtoList(logs), total },
    });
  } catch (err) {
    return res.json({ success: false, message: err.message });
  }
}

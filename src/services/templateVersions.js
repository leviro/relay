/**
 * Template version history.
 *
 * Every content-changing edit to a Template writes an immutable
 * TemplateVersion snapshot and bumps `Template.version`. Campaigns record the
 * version they were built from, so editing a template can never rewrite what an
 * already-queued campaign sends.
 */

import {
  TEMPLATE_VERSION_PROJECTION,
  toTemplateVersionDto,
  toTemplateVersionDtoList,
} from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import { writeAudit } from "../models/AuditLog.js";
import { Template } from "../models/Template.js";
import { TemplateVersion } from "../models/TemplateVersion.js";

const logger = createLogger("template-versions");

/** Fields whose change is worth a new version. */
const VERSIONED_FIELDS = [
  "name",
  "description",
  "messageType",
  "text",
  "caption",
  "mediaPath",
  "category",
  "variables",
];

/**
 * The subset of a template that a version snapshot stores.
 *
 * @param {object} template
 * @returns {object}
 */
function snapshotOf(template) {
  return {
    name: template.name,
    description: template.description ?? "",
    messageType: template.messageType ?? "text",
    text: template.text ?? "",
    caption: template.caption ?? "",
    mediaPath: template.mediaPath ?? null,
    category: template.category ?? "general",
    variables: (template.variables ?? []).map((variable) => ({
      name: variable.name,
      label: variable.label ?? variable.name,
      defaultValue: variable.defaultValue ?? "",
    })),
  };
}

/**
 * Names of the versioned fields that differ between two templates.
 *
 * @param {object} before
 * @param {object} after
 * @returns {string[]}
 */
export function diffTemplates(before, after) {
  const previous = snapshotOf(before ?? {});
  const next = snapshotOf(after ?? {});
  return VERSIONED_FIELDS.filter(
    (field) => JSON.stringify(previous[field]) !== JSON.stringify(next[field]),
  );
}

/**
 * Append a snapshot for a template's current content.
 *
 * @param {object} template a lean Template document (already saved)
 * @param {object} [meta]
 * @param {"create"|"update"|"restore"} [meta.changeType]
 * @param {string[]} [meta.changedFields]
 * @param {string} [meta.changeSummary]
 * @param {number} [meta.restoredFromVersion]
 * @param {string} [meta.createdBy]
 * @returns {Promise<object>} the version DTO
 */
export async function recordTemplateVersion(
  template,
  {
    changeType = "update",
    changedFields = [],
    changeSummary = "",
    restoredFromVersion,
    createdBy = "admin",
  } = {},
) {
  const doc = await TemplateVersion.create({
    templateId: template._id,
    version: template.version,
    ...snapshotOf(template),
    changeType,
    changedFields,
    changeSummary,
    restoredFromVersion,
    createdBy,
  });

  await writeAudit({
    user: createdBy,
    action: `template.${changeType}`,
    category: "template",
    result: "success",
    details: {
      templateId: String(template._id),
      templateName: template.name,
      version: template.version,
      changedFields,
      restoredFromVersion,
    },
  });

  logger.info(
    {
      templateId: String(template._id),
      version: template.version,
      changeType,
      changedFields,
    },
    "Template version recorded",
  );

  return toTemplateVersionDto(doc.toObject());
}

/**
 * A template's history, newest first.
 *
 * @param {string} templateId
 * @param {{limit?: number, offset?: number}} [options]
 * @returns {Promise<{versions: object[], total: number}>}
 */
export async function getTemplateVersions(
  templateId,
  { limit = 50, offset = 0 } = {},
) {
  const filter = { templateId };
  const [docs, total] = await Promise.all([
    TemplateVersion.find(filter, TEMPLATE_VERSION_PROJECTION)
      .sort({ version: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    TemplateVersion.countDocuments(filter),
  ]);
  return { versions: toTemplateVersionDtoList(docs), total };
}

/**
 * One specific version of a template.
 *
 * @param {string} templateId
 * @param {number} version
 * @returns {Promise<object|null>}
 */
export async function getTemplateVersion(templateId, version) {
  const doc = await TemplateVersion.findOne(
    { templateId, version: Number(version) },
    TEMPLATE_VERSION_PROJECTION,
  ).lean();
  return toTemplateVersionDto(doc);
}

/**
 * The content a campaign should send.
 *
 * Prefers the pinned version snapshot; falls back to the live template only
 * when no snapshot exists (templates created before versioning shipped).
 *
 * @param {string} templateId
 * @param {number|null|undefined} version
 * @returns {Promise<object|null>} a content snapshot, or `null` if unknown
 */
export async function resolveTemplateContent(templateId, version) {
  if (typeof templateId !== "string" || !templateId) return null;
  if (version) {
    const pinned = await TemplateVersion.findOne(
      { templateId, version: Number(version) },
      TEMPLATE_VERSION_PROJECTION,
    ).lean();
    if (pinned) return snapshotOf(pinned);
    logger.warn(
      { templateId: String(templateId), version },
      "Pinned template version missing — falling back to live template",
    );
  }
  const template = await Template.findById(templateId).lean();
  return template ? snapshotOf(template) : null;
}

/**
 * Restore a previous version as a new version at the head of the history.
 *
 * The history is never rewritten: restoring v2 over v5 produces a v6 whose
 * content matches v2, so the fact that v3–v5 existed is preserved.
 *
 * @param {string} templateId
 * @param {number} version
 * @param {{restoredBy?: string}} [options]
 * @returns {Promise<{template: object, version: object}>}
 * @throws when the template or the requested version does not exist
 */
export async function restoreTemplateVersion(
  templateId,
  version,
  { restoredBy = "admin" } = {},
) {
  const [template, snapshot] = await Promise.all([
    Template.findById(templateId).lean(),
    TemplateVersion.findOne({ templateId, version: Number(version) }).lean(),
  ]);
  if (!template) throw new Error("Template not found");
  if (!snapshot) throw new Error(`Version ${version} not found`);

  const content = snapshotOf(snapshot);
  const changedFields = diffTemplates(template, content);
  if (changedFields.length === 0) {
    // Already identical — restoring would add a version that changes nothing.
    return {
      template,
      version: await getTemplateVersion(templateId, template.version),
    };
  }

  const restored = await Template.findByIdAndUpdate(
    templateId,
    { $set: { ...content, updatedBy: restoredBy }, $inc: { version: 1 } },
    { lean: true, returnDocument: "after" },
  );

  const recorded = await recordTemplateVersion(restored, {
    changeType: "restore",
    changedFields,
    changeSummary: `Restored from version ${version}`,
    restoredFromVersion: Number(version),
    createdBy: restoredBy,
  });

  return { template: restored, version: recorded };
}

export default {
  diffTemplates,
  recordTemplateVersion,
  getTemplateVersions,
  getTemplateVersion,
  resolveTemplateContent,
  restoreTemplateVersion,
};

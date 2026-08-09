/**
 * Template DTOs — the versioned Template model, its version history, and the
 * legacy compose-form SimpleTemplate.
 */

import { idOf, iso, mapList, num, projection } from "./common.js";

export const TEMPLATE_FIELDS = [
  "name",
  "description",
  "messageType",
  "text",
  "caption",
  "mediaPath",
  "variables",
  "category",
  "version",
  "isArchived",
  "createdBy",
  "updatedBy",
  "createdAt",
  "updatedAt",
];

export const TEMPLATE_PROJECTION = projection(TEMPLATE_FIELDS);

function toVariableDto(variable) {
  if (!variable) return null;
  return {
    name: variable.name ?? "",
    label: variable.label ?? variable.name ?? "",
    defaultValue: variable.defaultValue ?? "",
  };
}

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTemplateDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    description: doc.description ?? "",
    messageType: doc.messageType ?? "text",
    text: doc.text ?? "",
    caption: doc.caption ?? "",
    hasMedia: Boolean(doc.mediaPath),
    variables: mapList(doc.variables, toVariableDto),
    category: doc.category ?? "general",
    version: num(doc.version, 1),
    isArchived: Boolean(doc.isArchived),
    createdBy: doc.createdBy ?? null,
    updatedBy: doc.updatedBy ?? null,
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    updated_at: iso(doc.updatedAt),
  };
}

export const TEMPLATE_CATEGORY_FIELDS = [
  "name",
  "key",
  "description",
  "color",
  "createdAt",
  "updatedAt",
];

export const TEMPLATE_CATEGORY_PROJECTION = projection(
  TEMPLATE_CATEGORY_FIELDS,
);

/**
 * @param {object|null} doc a TemplateCategory, optionally carrying a
 *   `templateCount` computed by the service
 * @returns {object|null}
 */
export function toTemplateCategoryDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    name: doc.name ?? "",
    key: doc.key ?? "",
    description: doc.description ?? "",
    color: doc.color ?? "primary",
    // How many templates are filed here. The manage dialog shows it so
    // deleting a category is an informed choice rather than a surprise.
    templateCount: num(doc.templateCount),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const toTemplateCategoryDtoList = (docs) =>
  mapList(docs, toTemplateCategoryDto);

export const TEMPLATE_VERSION_FIELDS = [
  "templateId",
  "version",
  "name",
  "description",
  "messageType",
  "text",
  "caption",
  "mediaPath",
  "variables",
  "category",
  "changeType",
  "changeSummary",
  "changedFields",
  "restoredFromVersion",
  "createdBy",
  "createdAt",
];

export const TEMPLATE_VERSION_PROJECTION = projection(TEMPLATE_VERSION_FIELDS);

/**
 * A single point in a template's history.
 *
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toTemplateVersionDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    templateId: doc.templateId ? String(doc.templateId) : null,
    version: num(doc.version, 1),
    name: doc.name ?? "",
    description: doc.description ?? "",
    messageType: doc.messageType ?? "text",
    text: doc.text ?? "",
    caption: doc.caption ?? "",
    hasMedia: Boolean(doc.mediaPath),
    variables: mapList(doc.variables, toVariableDto),
    category: doc.category ?? "general",
    changeType: doc.changeType ?? "update",
    changeSummary: doc.changeSummary ?? "",
    changedFields: doc.changedFields ?? [],
    restoredFromVersion: doc.restoredFromVersion ?? null,
    createdBy: doc.createdBy ?? null,
    createdAt: iso(doc.createdAt),
  };
}

export const SIMPLE_TEMPLATE_FIELDS = [
  "title",
  "content",
  "type",
  "mediaPath",
  "createdAt",
  "updatedAt",
];

export const SIMPLE_TEMPLATE_PROJECTION = projection(SIMPLE_TEMPLATE_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toSimpleTemplateDto(doc) {
  if (!doc) return null;
  return {
    id: idOf(doc),
    title: doc.title ?? "",
    content: doc.content ?? "",
    type: doc.type ?? "text",
    hasMedia: Boolean(doc.mediaPath),
    createdAt: iso(doc.createdAt),
    created_at: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    updated_at: iso(doc.updatedAt),
  };
}

export const toTemplateDtoList = (docs) => mapList(docs, toTemplateDto);
export const toTemplateVersionDtoList = (docs) =>
  mapList(docs, toTemplateVersionDto);
export const toSimpleTemplateDtoList = (docs) =>
  mapList(docs, toSimpleTemplateDto);

export default {
  toTemplateDto,
  toTemplateDtoList,
  toTemplateVersionDto,
  toTemplateVersionDtoList,
  toSimpleTemplateDto,
  toSimpleTemplateDtoList,
};

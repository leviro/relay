/**
 * The curated list of template categories.
 *
 * Two sources have to agree here. The collection is what the operator
 * manages; the `category` strings already stored on templates are what is
 * actually in use. Listing merges them, so a category that exists only because
 * an older template used it still appears (and can be adopted or renamed)
 * rather than vanishing from the picker the moment this collection is
 * introduced.
 *
 * Renaming a category rewrites the templates filed under it in the same
 * operation — the template stores the name, so a rename that skipped them
 * would silently orphan every one.
 */

import { toTemplateCategoryDtoList } from "../dto/index.js";
import { createLogger } from "../lib/logger.js";
import { Template } from "../models/Template.js";
import { TemplateCategory } from "../models/TemplateCategory.js";

const logger = createLogger("template-categories");

/** Always offered, never deleted: the default a template falls back to. */
export const DEFAULT_CATEGORY = "general";

/** @param {string} name */
function keyOf(name) {
  return String(name || "")
    .trim()
    .toLowerCase();
}

/**
 * @param {string} name
 * @returns {string} the trimmed name
 * @throws when it is empty or too long
 */
function requireName(name) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("A category name is required");
  if (trimmed.length > 60) throw new Error("That category name is too long");
  return trimmed;
}

/**
 * How many templates are filed under each category name.
 *
 * @returns {Promise<Map<string, number>>} keyed by lowercased name
 */
async function templateCountsByCategory() {
  const rows = await Template.aggregate([
    { $match: { isArchived: { $ne: true } } },
    { $group: { _id: "$category", count: { $sum: 1 } } },
  ]);
  const counts = new Map();
  for (const row of rows) {
    counts.set(keyOf(row._id || DEFAULT_CATEGORY), row.count);
  }
  return counts;
}

/**
 * Every category the picker should offer, curated ones first.
 *
 * @returns {Promise<object[]>} DTOs
 */
export async function listCategories() {
  const [stored, counts] = await Promise.all([
    TemplateCategory.find({}).sort({ name: 1 }).lean(),
    templateCountsByCategory(),
  ]);

  const byKey = new Map(stored.map((doc) => [doc.key, doc]));
  const merged = stored.map((doc) => ({
    ...doc,
    templateCount: counts.get(doc.key) ?? 0,
  }));

  // Categories in use that nobody has curated yet — including `general`, which
  // is the fallback and so must always be offered even on an empty install.
  for (const key of [...counts.keys(), DEFAULT_CATEGORY]) {
    if (!key || byKey.has(key)) continue;
    byKey.set(key, true);
    merged.push({
      _id: null,
      name: key,
      key,
      description: "",
      color: "neutral",
      templateCount: counts.get(key) ?? 0,
    });
  }

  merged.sort((a, b) => a.name.localeCompare(b.name));
  return toTemplateCategoryDtoList(merged);
}

/**
 * @param {{name: string, description?: string, color?: string}} input
 * @returns {Promise<object>} the created category, as a DTO
 * @throws when the name is taken
 */
export async function createCategory({ name, description = "", color }) {
  const trimmed = requireName(name);
  const key = keyOf(trimmed);
  const existing = await TemplateCategory.findOne({ key }).lean();
  if (existing) throw new Error("That category already exists");

  const doc = await TemplateCategory.create({
    name: trimmed,
    key,
    description: String(description || "").slice(0, 200),
    color: color || "primary",
  });
  logger.info({ category: trimmed }, "Template category created");
  const [dto] = toTemplateCategoryDtoList([doc.toObject()]);
  return dto;
}

/**
 * Rename or re-describe a category, carrying its templates with it.
 *
 * @param {string} id
 * @param {{name?: string, description?: string, color?: string}} patch
 * @returns {Promise<{category: object, templatesMoved: number}>}
 */
export async function updateCategory(id, patch) {
  const current = await TemplateCategory.findById(id);
  if (!current) throw new Error("Category not found");

  let templatesMoved = 0;
  if (patch.name !== undefined) {
    const trimmed = requireName(patch.name);
    const key = keyOf(trimmed);
    if (key !== current.key) {
      const clash = await TemplateCategory.findOne({ key }).lean();
      if (clash) throw new Error("That category already exists");
      // The templates store the name, so the rename has to reach them or they
      // are left filed under a category that no longer exists.
      const result = await Template.updateMany(
        { category: current.name },
        { $set: { category: trimmed } },
      );
      templatesMoved = result.modifiedCount ?? 0;
    }
    current.name = trimmed;
    current.key = key;
  }
  if (patch.description !== undefined) {
    current.description = String(patch.description || "").slice(0, 200);
  }
  if (patch.color !== undefined) current.color = patch.color || "primary";

  await current.save();
  logger.info(
    { category: current.name, templatesMoved },
    "Template category updated",
  );
  const [dto] = toTemplateCategoryDtoList([current.toObject()]);
  return { category: dto, templatesMoved };
}

/**
 * Remove a category. Templates filed under it are moved to `general` rather
 * than left pointing at something that no longer exists.
 *
 * @param {string} id
 * @returns {Promise<{templatesMoved: number}>}
 */
export async function deleteCategory(id) {
  const current = await TemplateCategory.findById(id);
  if (!current) throw new Error("Category not found");
  if (current.key === DEFAULT_CATEGORY) {
    throw new Error("The general category cannot be removed");
  }

  const result = await Template.updateMany(
    { category: current.name },
    { $set: { category: DEFAULT_CATEGORY } },
  );
  await current.deleteOne();
  logger.info(
    { category: current.name, templatesMoved: result.modifiedCount ?? 0 },
    "Template category deleted",
  );
  return { templatesMoved: result.modifiedCount ?? 0 };
}

export default {
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  DEFAULT_CATEGORY,
};

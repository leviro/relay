/**
 * A template category, as a thing in its own right.
 *
 * Categories used to exist only as whatever string the templates happened to
 * carry, which meant a category could not be created before the template that
 * used it, could not be renamed without editing every template, and could not
 * be spelled two ways without becoming two categories. It is a small list the
 * operator curates, so it gets a small collection.
 *
 * Templates still store the category **by name**, not by id. That is
 * deliberate: a template whose category was deleted keeps working and keeps
 * showing what it was filed under, rather than pointing at nothing. The
 * collection is the curated list; the string on the template is the filing.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const TemplateCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    // Lowercased `name`, so "Sales" and "sales" cannot both be created. Kept
    // as its own field because MongoDB's case-insensitive collation does not
    // apply to a plain unique index.
    key: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, default: "", maxlength: 200 },
    // Tailwind/DaisyUI semantic colour, for the filter chips.
    color: { type: String, default: "primary" },
  },
  { timestamps: true },
);

TemplateCategorySchema.index({ name: 1 });

export const TemplateCategory = model(
  "TemplateCategory",
  TemplateCategorySchema,
);

export default TemplateCategory;

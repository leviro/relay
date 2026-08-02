/**
 * Template Model
 * Message templates with variable substitution support
 *
 * A template is mutable, but every edit is snapshotted into a TemplateVersion
 * first (see src/models/TemplateVersion.js). `version` here always names the
 * snapshot matching the current content — which is what campaigns pin
 * themselves to, so a later edit cannot change what an in-flight campaign
 * sends.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const TemplateVariableSchema = new Schema(
  {
    name: { type: String, required: true }, // e.g. "first_name"
    label: { type: String }, // e.g. "First Name"
    defaultValue: { type: String, default: "" },
  },
  { _id: false },
);

const TemplateSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, default: "" },
    messageType: {
      type: String,
      enum: ["text", "image", "video", "audio", "document", "album"],
      default: "text",
    },
    text: { type: String, default: "" }, // Supports {{variable}} syntax
    caption: { type: String, default: "" },
    mediaPath: { type: String }, // Stored media file path
    variables: { type: [TemplateVariableSchema], default: [] },
    category: { type: String, default: "general" },

    // Monotonic revision counter, always equal to the newest TemplateVersion
    // for this template.
    version: { type: Number, default: 1, min: 1 },
    // Archived templates stay readable so historical campaigns still resolve,
    // but are hidden from the template list.
    isArchived: { type: Boolean, default: false },

    createdBy: { type: String, default: "admin" },
    updatedBy: { type: String },
  },
  {
    timestamps: true,
  },
);

// The list view filters archived templates and sorts by recency; the picker
// groups by category.
TemplateSchema.index({ isArchived: 1, createdAt: -1 });
TemplateSchema.index({ category: 1 });

// Extract variable names from text like "Hello {{first_name}}, your code is {{code}}"
TemplateSchema.statics.extractVariables = (text) => {
  const matches = text?.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || [];
  return [...new Set(matches.map((m) => m.replace(/\{\{|\}\}/g, "")))];
};

// Apply variables to template text
TemplateSchema.methods.applyVariables = function (data = {}) {
  let result = this.text || "";
  for (const [key, value] of Object.entries(data)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), value ?? "");
  }
  // Clear any unreplaced variables
  result = result.replace(/\{\{[^}]+\}\}/g, "");
  return result;
};

export const Template = model("Template", TemplateSchema);

/**
 * Template Model
 * Message templates with variable substitution support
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
    createdBy: { type: String, default: "admin" },
  },
  {
    timestamps: true,
  },
);

// Extract variable names from text like "Hello {{first_name}}, your code is {{code}}"
TemplateSchema.statics.extractVariables = function (text) {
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

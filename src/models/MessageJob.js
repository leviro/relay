/**
 * Template Model (Mongoose)
 * Message templates with variable support
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const TemplateSchema = new Schema(
  {
    title: { type: String, required: true },
    content: { type: String, default: "" },
    type: {
      type: String,
      enum: ["text", "image", "video", "audio", "document"],
      default: "text",
    },
    mediaPath: String,
    // Detected {{varName}} placeholders (auto-extracted on save)
    variables: [String],
  },
  { timestamps: true },
);

TemplateSchema.index({ type: 1 });

export const Template = model("Template", TemplateSchema);

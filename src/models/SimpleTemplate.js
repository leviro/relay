/**
 * SimpleTemplate Mongoose Model
 * Replaces the SQLite message_templates table
 * (Legacy compose-form templates — distinct from the MongoDB Template model with variables)
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const SimpleTemplateSchema = new Schema(
  {
    title: { type: String, required: true },
    content: { type: String, required: true },
    type: {
      type: String,
      default: "text",
      enum: ["text", "image", "video", "audio", "document"],
    },
    mediaPath: { type: String },
  },
  { timestamps: true },
);

export const SimpleTemplate = model("SimpleTemplate", SimpleTemplateSchema);

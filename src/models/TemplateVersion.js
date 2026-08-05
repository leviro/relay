/**
 * TemplateVersion Model
 *
 * An immutable snapshot of a Template's content at one point in time.
 *
 * Two problems this solves:
 *
 *  - **Campaigns don't break.** A campaign records the template version it was
 *    built from, so editing the template afterwards can never change what a
 *    queued or running campaign sends.
 *  - **Edits are auditable.** Every change records who made it, what changed,
 *    and the full content before and after, so a bad edit can be diffed and
 *    restored instead of reconstructed from memory.
 *
 * Rows are only ever inserted, never updated.
 */

import mongoose from "mongoose";

const { Schema, model, Types } = mongoose;

const TemplateVariableSnapshotSchema = new Schema(
  {
    name: { type: String, required: true },
    label: { type: String },
    defaultValue: { type: String, default: "" },
  },
  { _id: false },
);

const TemplateVersionSchema = new Schema(
  {
    templateId: {
      type: Types.ObjectId,
      ref: "Template",
      required: true,
      // No `index: true` here: the compound index below starts with this
      // field, and a compound index already serves every prefix of itself.
      // Declaring both builds two indexes — double the write cost and double
      // the RAM — for one query pattern.
    },
    version: { type: Number, required: true, min: 1 },

    // Full content snapshot — deliberately denormalized so a version can be
    // rendered or sent without reading the live template.
    name: { type: String, required: true },
    description: { type: String, default: "" },
    messageType: {
      type: String,
      enum: ["text", "image", "video", "audio", "document", "album"],
      default: "text",
    },
    text: { type: String, default: "" },
    caption: { type: String, default: "" },
    mediaPath: { type: String },
    variables: { type: [TemplateVariableSnapshotSchema], default: [] },
    category: { type: String, default: "general" },

    // Change metadata
    changeType: {
      type: String,
      enum: ["create", "update", "restore"],
      default: "update",
    },
    changeSummary: { type: String, default: "" },
    changedFields: { type: [String], default: [] },
    restoredFromVersion: { type: Number },
    createdBy: { type: String, default: "admin" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// History is always read newest-first for one template, and the pair must be
// unique so a concurrent double-edit can't produce two "version 4" rows.
TemplateVersionSchema.index({ templateId: 1, version: -1 }, { unique: true });

export const TemplateVersion = model("TemplateVersion", TemplateVersionSchema);

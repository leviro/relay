/**
 * Label Model
 * WhatsApp labels synced from Baileys events
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const LabelSchema = new Schema(
  {
    waId: { type: String, unique: true, required: true }, // WA's internal label ID
    name: { type: String, required: true },
    color: { type: Number, default: 0 },
    associatedJids: [String], // chat JIDs with this label applied
  },
  { timestamps: true },
);

export const Label = model("Label", LabelSchema);

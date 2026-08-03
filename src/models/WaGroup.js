/**
 * WaGroup Mongoose Model
 * Mirrors WhatsApp groups synced from Baileys events (replaces SQLite groups table)
 */
import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

const { Schema, model } = mongoose;
const WaGroupSchema = new Schema(
  {
    jid: { type: String, required: true, unique: true },
    name: { type: String },
    subject: { type: String },
    description: { type: String },
    owner: { type: String },
    creationTime: { type: Number },
    participantsCount: { type: Number, default: 0 },
    isAnnounce: { type: Boolean, default: false },
    isRestrict: { type: Boolean, default: false },
    userIsAdmin: { type: Boolean, default: false },
    canSend: { type: Boolean, default: true },
  },
  { timestamps: true },
);

withUniformTimestamps(WaGroupSchema);

// The compose/campaign group pickers list alphabetically and filter on canSend.
WaGroupSchema.index({ name: 1 });
WaGroupSchema.index({ canSend: 1 });

export const WaGroup = model("WaGroup", WaGroupSchema);

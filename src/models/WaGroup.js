/**
 * WaGroup Mongoose Model
 * Mirrors WhatsApp groups synced from Baileys events (replaces SQLite groups table)
 */
import mongoose from "mongoose";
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
  { timestamps: { updatedAt: "lastUpdated", createdAt: false } },
);
WaGroupSchema.index({ jid: 1 });
export const WaGroup = model("WaGroup", WaGroupSchema);

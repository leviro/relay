/**
 * WaChannel Mongoose Model
 * Mirrors WhatsApp channels/newsletters synced from Baileys events
 * (replaces SQLite channels_list table)
 */
import mongoose from "mongoose";
const { Schema, model } = mongoose;
const WaChannelSchema = new Schema(
  {
    jid: { type: String, required: true, unique: true },
    name: { type: String },
    description: { type: String },
    subscriberCount: { type: Number, default: 0 },
    role: { type: String },
    isVerified: { type: Boolean, default: false },
    inviteCode: { type: String },
    image: { type: String },
    isMuted: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: "lastUpdated" } },
);
WaChannelSchema.index({ jid: 1 });
export const WaChannel = model("WaChannel", WaChannelSchema);

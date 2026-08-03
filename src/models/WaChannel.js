/**
 * WaChannel Mongoose Model
 * Mirrors WhatsApp channels/newsletters synced from Baileys events
 * (replaces SQLite channels_list table)
 */
import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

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
    // Base64 data URI of the channel avatar. Never sent inside list payloads —
    // clients load it through the cached /api/media/channel/:jid/avatar route.
    image: { type: String },
    imageId: { type: String },
    imageUpdatedAt: { type: Date },
    isMuted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

withUniformTimestamps(WaChannelSchema);

// The channel list is always rendered alphabetically.
WaChannelSchema.index({ name: 1 });

export const WaChannel = model("WaChannel", WaChannelSchema);

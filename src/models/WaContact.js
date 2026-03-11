/**
 * WaContact Mongoose Model
 * Mirrors WhatsApp contacts synced from Baileys events (replaces SQLite contacts table)
 */
import mongoose from "mongoose";
const { Schema, model } = mongoose;
const WaContactSchema = new Schema(
  {
    jid: { type: String, required: true, unique: true },
    lid: { type: String },
    name: { type: String },
    phoneNumber: { type: String },
    notify: { type: String },
    status: { type: String },
    imgUrl: { type: String },
    isBusiness: { type: Boolean, default: false },
  },
  { timestamps: { updatedAt: "lastUpdated", createdAt: false } },
);
WaContactSchema.index({ jid: 1 });
export const WaContact = model("WaContact", WaContactSchema);

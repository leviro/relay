/**
 * WaContact Mongoose Model
 *
 * WhatsApp contacts synced from Baileys events. One document per person, not
 * per identifier: `jid` is the phone-number identity where it is known and the
 * `@lid` otherwise, with the other form kept alongside — see
 * [lib/waContactIdentity.js](../lib/waContactIdentity.js).
 *
 * `notify` is the contact's own push name, the only name an inbound message
 * carries; `name` is the address-book name, which only arrives through a
 * contact sync. Pickers render `name || notify`.
 */
import mongoose from "mongoose";
import { withUniformTimestamps } from "./timestamps.js";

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
  { timestamps: true },
);

withUniformTimestamps(WaContactSchema);

// Contact pickers list alphabetically and resolve recipients by phone number.
WaContactSchema.index({ name: 1 });
WaContactSchema.index({ phoneNumber: 1 });
// An inbound message addressed by LID has to find the same row the phone-JID
// sync created. Sparse: most rows have no LID, and a unique-looking index over
// a repeated `null` would be a different bug.
WaContactSchema.index({ lid: 1 }, { sparse: true });

export const WaContact = model("WaContact", WaContactSchema);

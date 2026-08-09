/**
 * Contact Mongoose Model
 *
 * The operator's own address book, maintained in this app — not the WhatsApp
 * directory, which is WaContact.
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const ContactSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phoneNumber: { type: String, required: true, unique: true, trim: true },
    notes: { type: String, default: "" },
    /**
     * validated:
     *  0 = not validated
     *  1 = on WhatsApp
     *  2 = not on WhatsApp
     *  3 = invalid phone number format
     */
    validated: { type: Number, default: 0, enum: [0, 1, 2, 3] },
  },
  { timestamps: true },
);

ContactSchema.index({ validated: 1 });

export const Contact = model("Contact", ContactSchema);

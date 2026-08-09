/**
 * ContactGroup Mongoose Model
 *
 * A named set of the operator's own contacts, used as a campaign audience.
 */
import mongoose from "mongoose";

const { Schema, model, Types } = mongoose;

const ContactGroupSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    members: [{ type: Types.ObjectId, ref: "Contact" }],
  },
  { timestamps: true },
);

export const ContactGroup = model("ContactGroup", ContactGroupSchema);

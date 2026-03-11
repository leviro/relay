/**
 * ContactGroup Mongoose Model
 * Replaces the SQLite local_groups + local_group_members tables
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

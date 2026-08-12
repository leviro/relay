/**
 * AdminUser Mongoose Model
 *
 * The dashboard's operator accounts.
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const AdminUserSchema = new Schema(
  {
    username: { type: String, required: true, unique: true, trim: true },
    passwordHash: { type: String, required: true },
    lastLogin: { type: Date },
    lastLoginIp: { type: String },
    passwordChangedAt: { type: Date },
    // Bumped to orphan every JWT issued before it — see
    // services/sessionVersion.js. Defaults to 0 so a token minted before this
    // field existed (which carries no `sv` and therefore reads as 0) stays
    // valid until the first revocation.
    sessionVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export const AdminUser = model("AdminUser", AdminUserSchema);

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
  },
  { timestamps: true },
);

export const AdminUser = model("AdminUser", AdminUserSchema);

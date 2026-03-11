/**
 * AdminUser Mongoose Model
 * Replaces the SQLite admin_users table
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

AdminUserSchema.index({ username: 1 });

export const AdminUser = model("AdminUser", AdminUserSchema);

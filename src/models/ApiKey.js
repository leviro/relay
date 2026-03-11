/**
 * ApiKey Mongoose Model
 * Replaces the SQLite api_keys table
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const ApiKeySchema = new Schema(
  {
    keyHash: { type: String, required: true, unique: true },
    keyPrefix: { type: String }, // e.g. "wask_abc...xyz" for display
    name: { type: String, required: true },
    createdBy: { type: String }, // username or ObjectId string
    expiresAt: { type: Date },
    maxRequests: { type: Number }, // null = unlimited
    allowedOrigins: [{ type: String }], // empty = any origin
    rateLimit: { type: Number, default: 100 },
    isActive: { type: Boolean, default: true },
    usageCount: { type: Number, default: 0 },
    lastUsed: { type: Date },
  },
  { timestamps: true },
);

ApiKeySchema.index({ keyHash: 1 });
ApiKeySchema.index({ isActive: 1 });

export const ApiKey = model("ApiKey", ApiKeySchema);

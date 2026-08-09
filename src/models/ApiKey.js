/**
 * ApiKey Mongoose Model
 *
 * Credentials for the `X-API-Key` /api/v1 surface. Only the hash is stored.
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
    // Empty = any address. Literals or CIDR ranges, IPv4 or IPv6; matched
    // against Express's `req.ip`, so `trust proxy` has to be right.
    allowedIps: [{ type: String }],
    rateLimit: { type: Number, default: 100 },
    isActive: { type: Boolean, default: true },
    usageCount: { type: Number, default: 0 },
    lastUsed: { type: Date },
  },
  { timestamps: true },
);

ApiKeySchema.index({ isActive: 1 });

export const ApiKey = model("ApiKey", ApiKeySchema);

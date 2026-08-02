/**
 * WaSession Mongoose Model
 * Replaces the SQLite wa_sessions table (tracks WA connection state)
 */
import mongoose from "mongoose";

const { Schema, model } = mongoose;

const WaSessionSchema = new Schema(
  {
    sessionId: { type: String, default: "default", unique: true },
    status: {
      type: String,
      default: "disconnected",
      enum: ["disconnected", "connecting", "connected", "qr", "logged_out"],
    },
    phoneNumber: { type: String },
    name: { type: String },
    profileImage: { type: String },
    data: { type: Schema.Types.Mixed },
  },
  { timestamps: true },
);

export const WaSession = model("WaSession", WaSessionSchema);

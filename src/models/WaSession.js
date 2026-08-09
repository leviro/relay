/**
 * WaSession Mongoose Model
 *
 * The last known WhatsApp connection state, so the API process can report a
 * status before the worker has published one.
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

/**
 * FCM registration tokens — one per browser that granted permission.
 *
 * A token is not a secret (it only lets the holder send *to* that browser
 * through this project's own credentials), but it is per-device, so the
 * collection is the fan-out list for push. Rows are removed when Firebase
 * reports one as gone; see `pushFcm.js`.
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const PushTokenSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    // Purely so the settings page can say "3 devices" and an operator can
    // recognise which is which.
    userAgent: { type: String, default: "" },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const PushToken = model("PushToken", PushTokenSchema);

export default PushToken;

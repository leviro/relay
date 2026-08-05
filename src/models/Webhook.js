/**
 * Webhook Model
 *
 * One document per endpoint the operator wants notified. `events` is the
 * subscription: a delivery is only attempted for an event the endpoint named,
 * so a receiver that only cares about `message.failed` is not woken by every
 * campaign progress tick.
 *
 * `secret` is AES-256-GCM ciphertext (see lib/secretCrypto.js) and `select:
 * false`. It has to be reversible — the sender signs each body with it, and the
 * receiver verifies against the same value — so it cannot be hashed. Only
 * `secretHint` ever reaches a response.
 *
 * `consecutiveFailures` / `disabledReason` implement the circuit breaker: an
 * endpoint that has been down for a long run of deliveries is switched off
 * rather than retried forever, because a dead URL otherwise turns every event
 * into queue backlog and log noise.
 */

import mongoose from "mongoose";
import { WEBHOOK_EVENT_NAMES } from "../events/webhookEvents.js";

const { Schema, model } = mongoose;

const WebhookSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    url: { type: String, required: true },
    events: {
      type: [String],
      enum: WEBHOOK_EVENT_NAMES,
      default: [],
      validate: {
        validator: (list) => Array.isArray(list) && list.length > 0,
        message: "A webhook must subscribe to at least one event",
      },
    },
    enabled: { type: Boolean, default: true },
    description: { type: String, default: "" },

    secret: { type: String, select: false },
    // Four-and-four preview, so the UI can show which secret is configured
    // without the secret itself ever leaving the server.
    secretHint: { type: String, default: "" },

    lastDeliveryAt: { type: Date },
    lastStatus: {
      type: String,
      enum: ["never", "success", "failed"],
      default: "never",
    },
    lastStatusCode: { type: Number },
    lastError: { type: String },
    consecutiveFailures: { type: Number, default: 0 },
    disabledReason: { type: String },

    deliveredCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },

    createdBy: { type: String, default: "admin" },
  },
  { timestamps: true },
);

// The dispatcher's only query: "who wants this event?"
WebhookSchema.index({ enabled: 1, events: 1 });

export const Webhook = model("Webhook", WebhookSchema);

/**
 * ChannelLink Model
 *
 * A mirroring rule between one WhatsApp target and one Telegram chat.
 *
 * Fan-out and fan-in are expressed by having several links, not by arrays:
 * `wa1 → tg1` and `wa1 → tg2` are two documents. That keeps each rule
 * individually enable-able, individually auditable, and makes the reverse
 * lookup ("which WhatsApp targets should this Telegram chat mirror to?") the
 * same query with the fields swapped.
 *
 * `direction` decides which way a send propagates:
 *   - `wa_to_tg`  send to WhatsApp → also send to Telegram
 *   - `tg_to_wa`  send to Telegram → also send to WhatsApp
 *   - `both`      either direction mirrors to the other
 */

import mongoose from "mongoose";

const { Schema, model } = mongoose;

const ChannelLinkSchema = new Schema(
  {
    waJid: { type: String, required: true },
    // The WhatsApp side's display name, denormalized so the links table can be
    // rendered without a directory lookup per row.
    waLabel: { type: String },

    telegramChatId: { type: String, required: true },
    telegramLabel: { type: String },
    // Denormalized alongside the label, for the same reason: the links page
    // groups rules by shape (group ↔ group, channel ↔ channel, …) and doing
    // that from the live directory would be a lookup per row. A link to a chat
    // the directory has never seen leaves this unset, which reads as "unknown"
    // rather than as a wrong kind.
    telegramType: {
      type: String,
      enum: ["private", "group", "supergroup", "channel"],
    },

    direction: {
      type: String,
      enum: ["wa_to_tg", "tg_to_wa", "both"],
      default: "wa_to_tg",
    },
    enabled: { type: Boolean, default: true },
    note: { type: String, default: "" },

    // Mirroring stats, useful for spotting a rule that silently stopped firing.
    mirroredCount: { type: Number, default: 0 },
    lastMirroredAt: { type: Date },
    createdBy: { type: String, default: "admin" },
  },
  { timestamps: true },
);

// One rule per pair — re-linking the same pair updates it rather than
// duplicating the mirror (which would send the message twice).
ChannelLinkSchema.index({ waJid: 1, telegramChatId: 1 }, { unique: true });
// The two resolution queries run on every mirrored send.
ChannelLinkSchema.index({ waJid: 1, enabled: 1 });
ChannelLinkSchema.index({ telegramChatId: 1, enabled: 1 });

export const ChannelLink = model("ChannelLink", ChannelLinkSchema);

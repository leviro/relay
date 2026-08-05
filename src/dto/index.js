/**
 * DTO layer barrel.
 *
 * Controllers and services import from here rather than reaching for a
 * Mongoose document directly, so the shape of every API response is defined in
 * exactly one place.
 */

export * from "./apiKey.js";
export * from "./audit.js";
export * from "./backup.js";
export * from "./campaign.js";
export * from "./common.js";
export * from "./contact.js";
export * from "./directory.js";
export * from "./gallery.js";
export * from "./job.js";
export * from "./recipientProfile.js";
export * from "./session.js";
export * from "./telegram.js";
export * from "./template.js";
export * from "./webhook.js";

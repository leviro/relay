/**
 * Session, admin-user and settings DTOs.
 *
 * `WaSession.data` holds the raw Baileys payload and `AdminUser.passwordHash`
 * holds a credential; neither is projected or mapped here.
 */

import { idOf, iso, num, projection } from "./common.js";

export const WA_SESSION_FIELDS = [
  "sessionId",
  "status",
  "phoneNumber",
  "name",
  "profileImage",
  "createdAt",
  "updatedAt",
];

export const WA_SESSION_PROJECTION = projection(WA_SESSION_FIELDS);

/**
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toWaSessionDto(doc) {
  if (!doc) return null;
  return {
    sessionId: doc.sessionId ?? "default",
    status: doc.status ?? "disconnected",
    phoneNumber: doc.phoneNumber ?? null,
    name: doc.name ?? null,
    profileImage: doc.profileImage ?? null,
    lastConnected: iso(doc.updatedAt),
    updatedAt: iso(doc.updatedAt),
  };
}

/**
 * The authenticated user as the SPA sees it — id and username, nothing else.
 *
 * @param {object|null} user a JWT payload or an AdminUser document
 * @returns {object|null}
 */
export function toUserDto(user) {
  if (!user) return null;
  return {
    id: user.userId ? String(user.userId) : idOf(user),
    username: user.username ?? null,
  };
}

export const SECURITY_STATUS_FIELDS = [
  "lastLogin",
  "lastLoginIp",
  "passwordChangedAt",
  "createdAt",
];

export const SECURITY_STATUS_PROJECTION = projection(SECURITY_STATUS_FIELDS);

/**
 * @param {object|null} doc an AdminUser document
 * @returns {object|null}
 */
export function toSecurityStatusDto(doc) {
  if (!doc) return null;
  return {
    lastLogin: iso(doc.lastLogin),
    lastLoginIp: doc.lastLoginIp || "N/A",
    passwordChangedAt: iso(doc.passwordChangedAt) ?? iso(doc.createdAt),
    activeSessions: 1,
  };
}

export const SETTINGS_FIELDS = [
  "key",
  "workingHours",
  "defaultDelayMinSeconds",
  "defaultDelayMaxSeconds",
  "maxGalleryBytes",
  "telegramChatId",
  "createdAt",
  "updatedAt",
];

export const SETTINGS_PROJECTION = projection(SETTINGS_FIELDS);

/**
 * Settings for the dashboard. The Telegram bot token is a credential and is
 * reported only as "configured or not".
 *
 * @param {object|null} doc
 * @returns {object|null}
 */
export function toSettingsDto(doc) {
  if (!doc) return null;
  const workingHours = doc.workingHours ?? {};
  return {
    workingHours: {
      enabled: Boolean(workingHours.enabled),
      startHour: num(workingHours.startHour, 9),
      startMinute: num(workingHours.startMinute, 0),
      endHour: num(workingHours.endHour, 21),
      endMinute: num(workingHours.endMinute, 0),
      workingDays: workingHours.workingDays ?? [0, 1, 2, 3, 4, 5, 6],
      timezone: workingHours.timezone ?? "UTC",
    },
    defaultDelayMinSeconds: num(doc.defaultDelayMinSeconds, 3),
    defaultDelayMaxSeconds: num(doc.defaultDelayMaxSeconds, 8),
    // null means "use the configured default"; the gallery service resolves it.
    maxGalleryBytes: doc.maxGalleryBytes ?? null,
    telegramChatId: doc.telegramChatId ?? null,
    telegramConfigured: Boolean(doc.telegramBotToken && doc.telegramChatId),
    updatedAt: iso(doc.updatedAt),
  };
}

export default {
  toWaSessionDto,
  toUserDto,
  toSecurityStatusDto,
  toSettingsDto,
};

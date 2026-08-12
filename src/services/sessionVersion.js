/**
 * Making a stolen session token stop working.
 *
 * A JWT is valid until it expires — nothing about clearing a cookie reaches
 * the copy an attacker took, so "log out" and "change your password" used to
 * mean nothing to a token already in someone else's hands: it kept working
 * from another machine for the rest of its 24 hours, on the REST API and on
 * the Socket.IO channel that carries the WhatsApp pairing QR.
 *
 * The fix is the one thing that makes a stateless token revocable: a counter
 * on the user that the token has to agree with. Every issued token carries the
 * version it was minted under (`sv`); bumping the stored counter orphans every
 * token that came before, everywhere, at once.
 *
 * Two decisions worth keeping:
 *
 *  - **A token with no `sv` counts as version 0**, which is what a fresh
 *    `AdminUser` also has. An install upgrading to this code therefore does
 *    not sign its operator out — but the first password change does, which is
 *    the case that matters.
 *  - **The lookup is cached for a few seconds.** Revocation is immediate in the
 *    process that performed it (the bump drops the entry); another API
 *    instance behind a load balancer converges within {@link CACHE_TTL_MS}.
 *    Weigh that against the 24 hours it replaces.
 */

import { AdminUser } from "../models/AdminUser.js";

/** How long a read of the stored counter may be reused. */
export const CACHE_TTL_MS = 5000;

/**
 * Keys only ever come from a signature-verified token, so this cannot be
 * grown by an unauthenticated caller. The cap is a backstop, not a defence.
 */
const MAX_CACHED_USERS = 64;

/** @type {Map<string, {version: number, expiresAt: number}>} */
const cache = new Map();

/** @param {string} userId */
export function invalidateSessionVersion(userId) {
  cache.delete(String(userId));
}

/** Drops everything — for tests, and for a process that has been idle. */
export function clearSessionVersionCache() {
  cache.clear();
}

/**
 * The stored counter, or `null` when the account no longer exists.
 *
 * @param {string} userId
 * @returns {Promise<number|null>}
 */
export async function currentSessionVersion(userId) {
  const key = String(userId ?? "");
  if (!key) return null;

  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.version;

  const user = await AdminUser.findById(key, { sessionVersion: 1 }).lean();
  if (!user) {
    cache.delete(key);
    return null;
  }

  const version = Number(user.sessionVersion) || 0;
  if (cache.size >= MAX_CACHED_USERS) cache.clear();
  cache.set(key, { version, expiresAt: Date.now() + CACHE_TTL_MS });
  return version;
}

/**
 * Whether a verified JWT payload still names a live session.
 *
 * Throws if the database is unreachable — the caller answers 503 rather than
 * 401, because "we cannot tell" is not the same statement as "you are logged
 * out" and an operator should not be told their session ended when it did not.
 *
 * @param {{userId?: string, sv?: number}|null} payload
 * @returns {Promise<boolean>}
 */
export async function isSessionCurrent(payload) {
  if (!payload?.userId) return false;
  const current = await currentSessionVersion(payload.userId);
  if (current === null) return false;
  return Number(payload.sv ?? 0) === current;
}

/**
 * Invalidate every token issued to this user, including the caller's own.
 *
 * @param {string} userId
 * @returns {Promise<number>} the new version
 */
export async function revokeSessions(userId) {
  const updated = await AdminUser.findByIdAndUpdate(
    userId,
    { $inc: { sessionVersion: 1 } },
    { returnDocument: "after", projection: { sessionVersion: 1 } },
  ).lean();
  invalidateSessionVersion(userId);
  return Number(updated?.sessionVersion) || 0;
}

export default {
  currentSessionVersion,
  isSessionCurrent,
  invalidateSessionVersion,
  clearSessionVersionCache,
  revokeSessions,
  CACHE_TTL_MS,
};

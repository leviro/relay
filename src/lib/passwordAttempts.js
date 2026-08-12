/**
 * A budget for guessing the admin password.
 *
 * `/auth/confirm-password` and the `requirePassword` guard both run Argon2id
 * against whatever the body carries, and both sat behind `requireAuth` alone —
 * so anyone holding a stolen session token had *unlimited* attempts at the
 * password itself, at 64 MB and three passes of CPU per try. Two things follow
 * from that: the password is guessable given enough time, and the guessing is
 * a denial-of-service on its own.
 *
 * Login is limited already; these were the two places that verify a password
 * without going through it.
 *
 * Two counters, because one attacker rotates addresses and one botnet targets
 * one account:
 *
 *  - **per account**, the ceiling that address rotation cannot raise;
 *  - **per account and address**, tighter, so a single client is stopped long
 *    before the account-wide budget is spent.
 *
 * A correct password clears both. An operator who mistypes twice and then gets
 * it right starts from zero again, so the limit is only ever reached by
 * someone who keeps being wrong.
 */

import { ipKeyGenerator } from "express-rate-limit";
import { createRateLimitStore } from "../middleware/rateLimitStore.js";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 20;
const MAX_PER_ACCOUNT_AND_IP = 8;

/**
 * The store carries this repo's standard failure policy: Redis normally, an
 * in-process counter while Redis is unreachable. Neither failing open (no
 * protection during an outage) nor failing closed (nobody can mint a
 * credential during an outage) is the right answer for this.
 */
const store = createRateLimitStore("password-confirm");
store.init({ windowMs: WINDOW_MS });

/**
 * @param {import("express").Request} req
 * @returns {{account: string, client: string}}
 */
function keysFor(req) {
  const account = String(req.user?.userId ?? "anonymous");
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  // The helper groups IPv6 by its delegated subnet, so a client holding a /64
  // cannot buy a fresh budget with every address in it.
  return { account, client: `${account}|${ipKeyGenerator(ip)}` };
}

/**
 * Count one attempt.
 *
 * @param {import("express").Request} req
 * @returns {Promise<{allowed: boolean, retryAfterSeconds: number}>}
 */
export async function countPasswordAttempt(req) {
  const { account, client } = keysFor(req);
  const [byAccount, byClient] = await Promise.all([
    store.increment(account),
    store.increment(client),
  ]);

  const overAccount = byAccount.totalHits > MAX_PER_ACCOUNT;
  const overClient = byClient.totalHits > MAX_PER_ACCOUNT_AND_IP;
  if (!overAccount && !overClient) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const resetAt = Math.max(
    overAccount ? (byAccount.resetTime?.getTime() ?? 0) : 0,
    overClient ? (byClient.resetTime?.getTime() ?? 0) : 0,
  );
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
  };
}

/**
 * Forget this account's failures — called when a password verifies.
 *
 * @param {import("express").Request} req
 */
export async function clearPasswordAttempts(req) {
  const { account, client } = keysFor(req);
  await Promise.all([store.resetKey(account), store.resetKey(client)]);
}

export default { countPasswordAttempt, clearPasswordAttempts };

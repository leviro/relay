/**
 * "The admin re-typed their password recently."
 *
 * Creating an API key or a webhook asks for the password again, because
 * whoever walks up to an unlocked dashboard should not be able to mint a
 * credential that outlives the session. Typing it for every one of those
 * actions is what actually happens though, so the confirmation is remembered
 * for the browser session.
 *
 * Remembered **server-side**, as a short-lived signed cookie — not by keeping
 * the password in the browser. `sessionStorage` holds only a boolean hint so
 * the UI knows whether to show the field; anyone who forges that hint simply
 * gets asked by the server anyway.
 *
 * A session cookie (no `maxAge`) so closing the browser ends it, plus an
 * absolute expiry in the token so a browser left open for days does not stay
 * confirmed forever.
 */

import jwt from "jsonwebtoken";
import { config } from "./config.js";

export const SUDO_COOKIE_NAME = "wa_sudo";

/**
 * The `iss` every sudo grant is minted with and verified against, and the one
 * algorithm accepted — the same values the dashboard token uses in
 * `services/auth.js` (`JWT_ISSUER` / `JWT_ALGORITHM` there). Verification has
 * to assert both, not just the signature: without `algorithms` the library
 * decides from the token's own header — the attacker-controlled half — and an
 * `iss` that is signed but never checked is decoration. A grant minted before
 * this pinning carries no `iss` and fails verification, so the operator simply
 * confirms their password once more after the deploy that carries this.
 */
export const SUDO_ISSUER = "leviro-relay";
const SUDO_ALGORITHM = "HS256";

/** Absolute ceiling, whatever the browser does with the cookie. */
const SUDO_TTL_SECONDS = 8 * 60 * 60;

const SUDO_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: config.nodeEnv === "production",
  sameSite: "strict",
  path: "/",
  // Deliberately no `maxAge`: this is a session cookie.
};

/**
 * @param {import("express").Response} res
 * @param {string} userId
 * @param {number} [sessionVersion] the session counter this grant belongs to,
 *   so a password change revokes the confirmation along with the token that
 *   earned it — otherwise re-logging in after a change silently inherits it
 */
export function grantSudo(res, userId, sessionVersion = 0) {
  const token = jwt.sign(
    {
      sub: String(userId),
      scope: "sudo",
      sv: Number(sessionVersion) || 0,
    },
    config.jwtSecret,
    {
      expiresIn: SUDO_TTL_SECONDS,
      issuer: SUDO_ISSUER,
      algorithm: SUDO_ALGORITHM,
    },
  );
  res.cookie(SUDO_COOKIE_NAME, token, SUDO_COOKIE_OPTIONS);
}

/**
 * @param {import("express").Request} req
 * @returns {boolean} whether this request carries a live confirmation for the
 *   user it is authenticated as
 */
export function hasSudo(req) {
  const token = req.cookies?.[SUDO_COOKIE_NAME];
  if (!token) return false;
  try {
    const payload = jwt.verify(token, config.jwtSecret, {
      issuer: SUDO_ISSUER,
      algorithms: [SUDO_ALGORITHM],
    });
    // Bound to the user *and* to the session generation: a grant does not
    // survive logging in as someone else, nor a revocation. `req.user` has
    // already been checked against the stored counter by `requireAuth`, so
    // comparing against it needs no second database read.
    return (
      payload.scope === "sudo" &&
      String(payload.sub) === String(req.user?.userId) &&
      Number(payload.sv ?? 0) === Number(req.user?.sv ?? 0)
    );
  } catch {
    return false;
  }
}

/**
 * Clear the grant with the same cookie options it was set with. A clear
 * without `path`/`domain`/`secure`/`httpOnly`/`sameSite` can miss the cookie
 * it is meant to remove — the browser keys the clear to the same attributes —
 * so revocation has to mirror the set exactly.
 *
 * @param {import("express").Response} res
 */
export function revokeSudo(res) {
  res.clearCookie(SUDO_COOKIE_NAME, SUDO_COOKIE_OPTIONS);
}

export default { grantSudo, hasSudo, revokeSudo, SUDO_COOKIE_NAME };

/**
 * The session cookie's attributes, in one place.
 *
 * A cookie is only removed when the clearing response repeats the attributes
 * it was set with — a `clearCookie` that omits `secure`/`sameSite`/`path`
 * produces a `Set-Cookie` the browser does not match against the stored one,
 * so the session survives a logout or a password change. Sharing one object
 * between the set and every clear is what stops the two drifting apart.
 *
 * `path` is stated explicitly because `res.cookie` defaults it to the current
 * request path while `res.clearCookie` defaults it to `/`.
 */

import { config } from "./config.js";

export const AUTH_COOKIE_NAME = "auth_token";

export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: config.isProd,
  sameSite: "strict",
  path: "/",
};

export default { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS };

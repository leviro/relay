/**
 * Guards the actions that mint or reveal a credential: API keys and webhook
 * endpoints (whose signing secret is shown once).
 *
 * Accepts either a live confirmation from this browser session, or the
 * password in the request body — the latter is how the first such action in a
 * session confirms, and it grants the former on the way through.
 *
 * The failure is a distinct code so the client can tell "you need to confirm"
 * apart from "that password was wrong": the first opens the prompt, the second
 * shows an error inside it.
 */

import { createLogger } from "../lib/logger.js";
import { grantSudo, hasSudo } from "../lib/sudoGrant.js";
import { AdminUser } from "../models/AdminUser.js";
import { verifyPassword } from "../services/auth.js";

const logger = createLogger("require-password");

export const PASSWORD_REQUIRED_CODE = "PASSWORD_REQUIRED";
export const PASSWORD_INVALID_CODE = "PASSWORD_INVALID";

/**
 * Reply in whichever envelope the route already uses — `/api/v1` has
 * `res.apiError`, the dashboard routes do not.
 */
function deny(res, code, status) {
  if (typeof res.apiError === "function") {
    return res.apiError(code, code, status);
  }
  return res.status(status).json({ success: false, error: code, code });
}

export async function requirePassword(req, res, next) {
  try {
    if (hasSudo(req)) {
      // Already confirmed this session; the body never has to carry it.
      if (req.body) delete req.body.password;
      return next();
    }

    const password = req.body?.password;
    if (!password) return deny(res, PASSWORD_REQUIRED_CODE, 401);

    const user = await AdminUser.findById(req.user?.userId, {
      passwordHash: 1,
    }).lean();
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return deny(res, PASSWORD_INVALID_CODE, 401);
    }

    grantSudo(res, req.user.userId);
    // Removed before the controller sees it, so no handler can accidentally
    // persist or log the password it was sent.
    delete req.body.password;
    return next();
  } catch (error) {
    logger.error({ err: error }, "Password confirmation failed");
    return deny(res, PASSWORD_INVALID_CODE, 401);
  }
}

export default {
  requirePassword,
  PASSWORD_REQUIRED_CODE,
  PASSWORD_INVALID_CODE,
};

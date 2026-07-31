const INTERNAL_HEADER = "x-requested-with";
const INTERNAL_HEADER_VALUE = "wa-scheduler-spa";

/**
 * Gates the internal `/api/*` surface (session-cookie auth, used only by the
 * bundled React SPA) so it isn't casually reachable from a browser address
 * bar or a bare Postman request. `/api/v1/*` is the intentionally-external,
 * X-API-Key-authenticated surface and is left untouched.
 */
export function internalOnly(req, res, next) {
  if (req.path.startsWith("/v1/")) return next();

  if (req.get(INTERNAL_HEADER) !== INTERNAL_HEADER_VALUE) {
    return res
      .status(404)
      .json({ success: false, error: "Endpoint not found" });
  }

  next();
}

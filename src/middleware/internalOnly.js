const INTERNAL_HEADER = "x-requested-with";
export const INTERNAL_HEADER_VALUE = "leviro-relay-spa";

/**
 * The value this header carried before the rename, still accepted.
 *
 * **A deliberate compatibility allowance, not a leftover.** The service
 * worker caches the app shell, so the first load after this deploy is served
 * by the *old* bundle — which sends the old value. Accepting only the new one
 * would 404 every internal call until the worker updated, which reads as "the
 * whole app broke" rather than "an asset is stale".
 *
 * Removable one release after the rename ships, by which point no cached
 * shell old enough to send it can still be in use.
 */
const LEGACY_HEADER_VALUE = "wa-scheduler-spa";

/**
 * Gates the internal `/api/*` surface (session-cookie auth, used only by the
 * bundled React SPA) so it isn't casually reachable from a browser address
 * bar or a bare Postman request. `/api/v1/*` is the intentionally-external,
 * X-API-Key-authenticated surface and is left untouched.
 */
export function internalOnly(req, res, next) {
  if (req.path.startsWith("/v1/")) return next();

  const sent = req.get(INTERNAL_HEADER);
  if (sent !== INTERNAL_HEADER_VALUE && sent !== LEGACY_HEADER_VALUE) {
    return res
      .status(404)
      .json({ success: false, error: "Endpoint not found" });
  }

  next();
}

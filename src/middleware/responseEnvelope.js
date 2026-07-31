export function responseEnvelope(req, res, next) {
  // /api/v1/* is the frozen, X-API-Key-authenticated external surface
  // (see src/middleware/apiResponse.js) — its response shape must not be
  // touched here.
  if (req.path.startsWith("/v1/")) return next();

  const originalJson = res.json.bind(res);

  res.json = (payload) => {
    if (payload?.success === true)
      return originalJson({ data: null, ...payload });
    if (payload?.success === false) {
      const error =
        typeof payload.error === "object"
          ? payload.error.message
          : payload.error || payload.message || "An error occurred";
      const code =
        typeof payload.error === "object" ? payload.error.code : payload.code;
      const details =
        payload.details ||
        (payload.warning
          ? {
              warning: true,
              nextSlot: payload.nextSlot,
              options: payload.options,
            }
          : undefined);
      return originalJson({
        success: false,
        error,
        ...(code ? { code } : {}),
        ...(details ? { details } : {}),
        ...(payload.validationErrors
          ? { validationErrors: payload.validationErrors }
          : {}),
      });
    }
    if (res.statusCode >= 400)
      return originalJson({
        success: false,
        error: payload?.error || payload?.message || "An error occurred",
      });
    return originalJson({ success: true, data: payload ?? null });
  };

  next();
}

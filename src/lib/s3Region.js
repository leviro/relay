/**
 * The region a request is signed for — and, when no custom endpoint is set,
 * the hostname it is sent to (`s3.<region>.amazonaws.com`).
 *
 * A region is two lowercase letters, a hyphenated name, and a number
 * (`eu-central-1`, `us-gov-west-1`): anything else cannot be a region, and
 * the characters it would need to smuggle in — a slash, a dot, whitespace,
 * a scheme, an `@` — are exactly the ones that would bend the hostname or
 * the SigV4 scope into something else. `auto` is R2's fixed region and is
 * accepted as-is; an absent region means `auto` too.
 *
 * This lives on its own rather than in the S3 client because two callers
 * need it: the client, at use time, and the backup service, at save time —
 * and the service's tests double the client module, so a validator reached
 * through the client would be a stub there instead of the real rule.
 *
 * @param {unknown} region
 * @returns {string} the region to use
 * @throws when the region cannot be one
 */
export function validateRegion(region) {
  const value = String(region ?? "").trim();
  if (!value || value === "auto") return "auto";
  if (/^[a-z]{2}-[a-z]+(?:-[a-z]+)*-[0-9]+$/.test(value)) return value;
  throw new Error(
    `Invalid S3 region "${value}": use a region such as eu-central-1, ` +
      `us-east-1 or auto`,
  );
}

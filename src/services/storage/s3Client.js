/**
 * S3-compatible object storage: AWS S3, Cloudflare R2, Backblaze B2, MinIO.
 *
 * Signature Version 4 by hand rather than pulling in `@aws-sdk/client-s3`,
 * which is tens of megabytes of generated code for the three operations this
 * needs (PUT, LIST, DELETE). The algorithm is fully specified and stable, and
 * `crypto` + `fetch` are both already here.
 *
 * R2 is S3 with a different endpoint and a fixed `auto` region — the only
 * provider difference is the endpoint, so both go through this one client.
 *
 * The payload is always hashed up front (`x-amz-content-sha256` carries the
 * real digest, never `UNSIGNED-PAYLOAD`), so a truncated upload fails the
 * signature check at the edge instead of landing as a corrupt backup.
 *
 * Endpoint safety (see {@link endpointOf}): only `http:`/`https:` schemes,
 * `https:` when no scheme is given, redirects never followed, and an endpoint
 * that is — or resolves to — a private/loopback address is refused unless the
 * operator explicitly opted that destination in with `allowPrivateEndpoint`.
 * There is deliberately no blanket private-address block: a self-hosted MinIO
 * on `http://localhost:9000` or `10.x`/`192.168.x` is a legitimate deployment,
 * so the opt-in is per destination, not global. The flag travels with the
 * backup destination's stored credentials
 * (`allowPrivateEndpoint: "true"`; see src/dto/backup.js).
 *
 * DNS rebinding is closed, not just checked: {@link endpointOf} resolves the
 * endpoint hostname, checks every answer, and hands the approved addresses to
 * the request, which dials one of *those* through a pinned `lookup` (see
 * `pinnedLookup` in src/lib/agentRequest.js). The hostname still travels in
 * `Host` and in the TLS SNI, so virtual hosts and certificates keep working —
 * pinning the socket does not break TLS, it only fixes which address the
 * socket dials. TLS verification is never disabled: requests use Node's
 * default agent with no `rejectUnauthorized` override.
 *
 * The region is validated too (see {@link validateRegion}): it is
 * interpolated into the AWS endpoint hostname and the SigV4 scope, so a value
 * carrying a slash, a dot, whitespace or a scheme must never reach either.
 */

import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { pinnedLookup } from "../../lib/agentRequest.js";
import { parseIp } from "../../lib/ipAllowlist.js";
import { createLogger } from "../../lib/logger.js";
import { validateRegion } from "../../lib/s3Region.js";
import { isBlockedAddress } from "../../lib/ssrfGuard.js";

export { validateRegion };

const logger = createLogger("s3-client");
const ALGORITHM = "AWS4-HMAC-SHA256";
const SERVICE = "s3";

/**
 * Every outbound call needs a deadline, or a storage provider that stops
 * answering holds a worker slot open indefinitely — and BullMQ then declares
 * the job stalled and hands the same backup to a second worker while the first
 * is still waiting.
 *
 * Metadata calls get a short one; an upload's ceiling has to accommodate a
 * multi-gigabyte archive on a slow link, so it is generous rather than absent.
 */
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 60 * 60_000;

/** S3 returns at most 1,000 keys per ListObjectsV2 response. */
export const MAX_LIST_KEYS = 1000;

/**
 * A response body larger than this is not read. Listings and error bodies
 * are small XML; a provider answering megabytes to a HEAD-like call is
 * either broken or hostile, and buffering it unboundedly is how a worker
 * runs out of memory mid-backup.
 */
const MAX_S3_RESPONSE_BYTES = 1024 * 1024;

/**
 * @param {Buffer|string} key
 * @param {string} data
 * @returns {Buffer}
 */
function hmac(key, data) {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

/**
 * @param {string} data
 * @returns {string}
 */
function sha256Hex(data) {
  return crypto.createHash("sha256").update(data, "utf8").digest("hex");
}

/**
 * Percent-encode for S3's canonical request. `encodeURIComponent` leaves
 * `!'()*` alone, which S3 expects to be encoded, and the signature is computed
 * over the encoded form — a mismatch is a 403, not a warning.
 *
 * @param {string} value
 * @param {boolean} [encodeSlash]
 * @returns {string}
 */
function uriEncode(value, encodeSlash = true) {
  return String(value)
    .split("")
    .map((char) => {
      if (/[A-Za-z0-9_.~-]/.test(char)) return char;
      if (char === "/") return encodeSlash ? "%2F" : "/";
      return Array.from(Buffer.from(char, "utf8"))
        .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`)
        .join("");
    })
    .join("");
}

/**
 * The S3 bucket naming rules (https://docs.aws.amazon.com/AmazonS3/latest/
 * userguide/bucketnamingrules.html), enforced before any request is signed:
 * a bucket that cannot exist should fail here with a readable message, not
 * at the provider with a signature over a malformed path.
 *
 * @param {unknown} bucket
 * @throws when the bucket name is missing or cannot be a bucket name
 */
export function validateBucketName(bucket) {
  const name = String(bucket ?? "");
  if (!name) throw new Error("An S3 bucket name is required");
  if (name.length < 3 || name.length > 63) {
    throw new Error(
      `Invalid S3 bucket name "${name}": must be 3–63 characters`,
    );
  }
  if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(name) || name.includes("..")) {
    throw new Error(
      `Invalid S3 bucket name "${name}": use lowercase letters, numbers, hyphens and dots only`,
    );
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) {
    throw new Error(
      `Invalid S3 bucket name "${name}": a bucket name cannot be an IP address`,
    );
  }
}

/**
 * The credentials a request cannot be made without, checked before anything
 * is signed or sent so a half-configured destination fails fast and locally.
 *
 * @param {object} credentials
 * @throws when the access key, the secret key or the bucket is missing
 */
export function validateS3Credentials(credentials) {
  if (!credentials || typeof credentials !== "object") {
    throw new Error("S3 credentials are required");
  }
  if (!credentials.accessKeyId || typeof credentials.accessKeyId !== "string") {
    throw new Error("An S3 access key id is required");
  }
  if (
    !credentials.secretAccessKey ||
    typeof credentials.secretAccessKey !== "string"
  ) {
    throw new Error("An S3 secret access key is required");
  }
  validateBucketName(credentials.bucket);
}

/**
 * Whether the operator explicitly opted this destination in to private
 * endpoints. The flag is stored with the destination's credentials, so it
 * arrives here as the boolean a direct caller passes or as the string the
 * encrypted credential map round-trips it to (`"true"`/`"false"`).
 *
 * @param {object} credentials
 * @returns {boolean}
 */
export function allowPrivateEndpointOf(credentials) {
  const value = credentials?.allowPrivateEndpoint;
  return (
    value === true ||
    value === 1 ||
    (typeof value === "string" && value.trim().toLowerCase() === "true")
  );
}

function stripBrackets(hostname) {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

/**
 * Refuse an endpoint that is — or resolves to — a private/loopback address,
 * unless the operator opted this destination in, and return the addresses
 * the request may dial.
 *
 * A literal address is checked directly. A hostname is resolved and *every*
 * answer is checked, not just the first: a host returning one public address
 * and one loopback address would otherwise be reachable on a retry. A name
 * that cannot be resolved at all fails closed — the request could not be made
 * anyway, and guessing at its safety is not an option.
 *
 * The returned addresses are what closes DNS rebinding: the caller connects
 * to one of these through a pinned `lookup` instead of resolving the name a
 * second time, so a name that answered public for this check cannot answer
 * private a millisecond later for the connection. The check runs even when
 * the destination opted in — the opt-in allows a private answer, it does not
 * waive knowing which address the socket will dial.
 *
 * @param {URL} url
 * @param {boolean} allowPrivate
 * @returns {Promise<Array<{address: string, family: number}>>} the approved
 *   addresses, and the only ones the request may connect to
 * @throws when the endpoint must not be reached without an explicit opt-in
 */
async function assertEndpointAllowed(url, allowPrivate) {
  const hostname = stripBrackets(url.hostname);

  if (parseIp(hostname)) {
    if (!allowPrivate && isBlockedAddress(hostname)) {
      throw new Error(
        `Refusing S3 endpoint ${hostname}: it is a private/loopback address. ` +
          `Set allowPrivateEndpoint for this backup destination to use a ` +
          `private S3-compatible endpoint such as MinIO.`,
      );
    }
    return [{ address: hostname, family: hostname.includes(":") ? 6 : 4 }];
  }

  let answers;
  try {
    answers = await dns.lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve S3 endpoint host "${hostname}"`);
  }
  if (answers.length === 0) {
    throw new Error(`Could not resolve S3 endpoint host "${hostname}"`);
  }
  if (!allowPrivate) {
    const blocked = answers.find((answer) => isBlockedAddress(answer.address));
    if (blocked) {
      throw new Error(
        `Refusing S3 endpoint "${hostname}": it resolves to a private address ` +
          `(${blocked.address}). Set allowPrivateEndpoint for this backup ` +
          `destination to use a private S3-compatible endpoint such as MinIO.`,
      );
    }
  }
  return answers.map((answer) => ({
    address: answer.address,
    family: answer.family,
  }));
}

/**
 * The endpoint and host a request goes to.
 *
 * Path-style addressing (`https://host/bucket/key`) is used throughout: R2,
 * MinIO and every other S3-compatible service support it, while virtual-host
 * style needs per-provider DNS assumptions.
 *
 * Hardening, in order:
 *
 *  - **Scheme.** Only `http:` and `https:`. A `file:` or `ftp:` endpoint is
 *    not something `fetch` should ever be pointed at.
 *  - **Default.** No scheme means `https:` — the old code did this too, but
 *    only for values not starting with `http`, which also let a bare `httpx:`
 *    through to `new URL` unexamined.
 *  - **No credentials in the URL.** They would be logged with it and sent to
 *    whatever the host resolves to; S3 authenticates with the signature.
 *  - **Private addresses.** See {@link assertEndpointAllowed}: refused
 *    unless this destination opted in with `allowPrivateEndpoint`, and the
 *    addresses the check approved are the only ones the request may dial —
 *    the socket is pinned to them, so DNS rebinding cannot swap in a
 *    different address between the check and the connection.
 *  - **Region.** Validated before it is interpolated into a hostname or a
 *    signature scope (see {@link validateRegion}).
 *  - **Credentials and bucket.** Validated here so every caller — upload,
 *    list, delete, test — fails fast on a half-configured destination.
 *
 * No endpoint at all means AWS itself (`s3.<region>.amazonaws.com`), a known
 * public host that needs no resolution check — and no pin, since there is
 * nothing operator-supplied to pin.
 *
 * @param {object} credentials `{accessKeyId, secretAccessKey, bucket,
 *   region?, endpoint?, allowPrivateEndpoint?}`
 * @returns {Promise<{origin: string, region: string, addresses:
 *   Array<{address: string, family: number}>|null}>} `addresses` is null for
 *   the AWS default host, and the checked addresses for a custom endpoint
 */
export async function endpointOf(credentials) {
  validateS3Credentials(credentials);
  const region = validateRegion(credentials.region);
  if (!credentials.endpoint) {
    return {
      origin: `https://s3.${region}.amazonaws.com`,
      region,
      addresses: null,
    };
  }
  const raw = String(credentials.endpoint).trim();
  if (!raw) {
    return {
      origin: `https://s3.${region}.amazonaws.com`,
      region,
      addresses: null,
    };
  }
  let url;
  try {
    url = raw.includes("://") ? new URL(raw) : new URL(`https://${raw}`);
  } catch {
    throw new Error(`"${raw}" is not a valid S3 endpoint`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("An S3 endpoint must use http or https");
  }
  if (url.username || url.password) {
    throw new Error("An S3 endpoint cannot carry credentials");
  }
  const addresses = await assertEndpointAllowed(
    url,
    allowPrivateEndpointOf(credentials),
  );
  return { origin: url.origin, region, addresses };
}

/**
 * Sign a request and return the headers to send with it.
 *
 * @param {object} params
 * @param {string} params.method
 * @param {URL} params.url
 * @param {Record<string, string>} params.headers must include `host`
 * @param {string} params.payloadHash lowercase hex SHA-256 of the body
 * @param {object} params.credentials
 * @param {string} params.region
 * @param {Date} params.now
 * @returns {Record<string, string>}
 */
function signRequest({
  method,
  url,
  headers,
  payloadHash,
  credentials,
  region,
  now,
}) {
  const amzDate = `${now.toISOString().replace(/[:-]|\.\d{3}/g, "")}`;
  const dateStamp = amzDate.slice(0, 8);

  const allHeaders = {
    ...headers,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };

  const sortedNames = Object.keys(allHeaders)
    .map((name) => name.toLowerCase())
    .sort();
  const canonicalHeaders = sortedNames
    .map((name) => {
      const value = Object.entries(allHeaders).find(
        ([key]) => key.toLowerCase() === name,
      )[1];
      return `${name}:${String(value).trim()}\n`;
    })
    .join("");
  const signedHeaders = sortedNames.join(";");

  const canonicalQuery = [...url.searchParams.entries()]
    .map(([key, value]) => [uriEncode(key), uriEncode(value)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

  const canonicalRequest = [
    method,
    uriEncode(decodeURIComponent(url.pathname), false),
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${region}/${SERVICE}/aws4_request`;
  const stringToSign = [
    ALGORITHM,
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = hmac(
    hmac(
      hmac(hmac(`AWS4${credentials.secretAccessKey}`, dateStamp), region),
      SERVICE,
    ),
    "aws4_request",
  );
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign, "utf8")
    .digest("hex");

  return {
    ...allHeaders,
    Authorization: `${ALGORITHM} Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/**
 * @param {{status: number, body: string}} response
 * @param {string} what
 * @returns {string} the response body, for callers that parse it
 * @throws with the provider's own error text, which is far more useful than
 *   a bare status code when a bucket name or region is wrong
 */
function ensureOk(response, what) {
  if (response.status >= 200 && response.status < 300) return response.body;
  const body = response.body || "";
  const detail =
    /<Message>([^<]+)<\/Message>/.exec(body)?.[1] || body.slice(0, 300);
  throw new Error(
    `${what} failed (${response.status})${detail ? `: ${detail}` : ""}`,
  );
}

// Every request below goes through `requestS3`, and none of them follows a
// redirect: `node:http`/`node:https` never follow one on their own, and a
// signed request to a checked endpoint must never be silently re-sent
// somewhere else — a provider that answers 3xx is a misconfiguration to
// surface, not a hop to follow. `ensureOk` turns any 3xx into an error, so a
// `302 http://169.254.169.254` is refused rather than chased, the same rule
// the webhook sender applies for the same reason (see src/lib/ssrfGuard.js).

/**
 * One S3 request, over `node:http`/`node:https` rather than `fetch`.
 *
 * `fetch` re-resolves the hostname itself when it connects, with no hook in
 * between — so a check that the endpoint was safe and the connection that
 * followed it could be about two different addresses. A request made here
 * takes a `lookup` pinned to the addresses the check approved (see
 * `pinnedLookup` in src/lib/agentRequest.js): the socket dials one of
 * *those*, while the hostname still travels in `Host` and in the TLS SNI, so
 * virtual hosts and certificates keep working and TLS verification is never
 * touched — there is deliberately no agent here that could switch it off,
 * and a pinned request opts out of socket pooling, because a reused
 * keep-alive socket never calls `lookup` at all.
 *
 * @param {object} params
 * @param {URL} params.url
 * @param {string} params.method
 * @param {Record<string, string>} params.headers must include `host`
 * @param {import("node:fs").ReadStream} [params.bodyStream]
 * @param {number} params.timeoutMs
 * @param {Array<{address: string, family: number}>|null} params.addresses
 *   the checked addresses to pin the socket to, or null for the AWS default
 *   host, which resolves normally
 * @returns {Promise<{status: number, body: string}>}
 */
function requestS3({ url, method, headers, bodyStream, timeoutMs, addresses }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const options = {
      method,
      headers,
      // A deadline, or a provider that stops answering holds a worker slot
      // open indefinitely — see REQUEST_TIMEOUT_MS above.
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (addresses) {
      // A fresh agent per pinned request: the shared agent pools sockets by
      // host:port, and a pooled socket never calls `lookup`.
      options.agent = new transport.Agent({ keepAlive: false });
      options.lookup = pinnedLookup(addresses);
    }
    const req = transport.request(url, options, (res) => {
      const chunks = [];
      let size = 0;
      let failed = false;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_S3_RESPONSE_BYTES && !failed) {
          failed = true;
          const error = new Error(
            `S3 response exceeded ${MAX_S3_RESPONSE_BYTES} bytes`,
          );
          req.destroy(error);
          reject(error);
          return;
        }
        chunks.push(chunk);
      });
      res.on("end", () => {
        if (!failed) {
          resolve({
            status: res.statusCode,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        }
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    if (bodyStream) {
      bodyStream.on("error", (error) => req.destroy(error));
      bodyStream.pipe(req);
    } else {
      req.end();
    }
  });
}

/**
 * Upload a local file as an object.
 *
 * @param {object} params
 * @param {object} params.credentials `{accessKeyId, secretAccessKey, bucket, region?, endpoint?}`
 * @param {string} params.key object key, `/`-separated
 * @param {string} params.filePath
 * @param {number} params.sizeBytes
 * @param {string} params.checksum lowercase hex SHA-256 of the file
 * @param {string} [params.contentType]
 * @returns {Promise<{key: string, location: string}>}
 */
export async function uploadObject({
  credentials,
  key,
  filePath,
  sizeBytes,
  checksum,
  contentType = "application/gzip",
}) {
  const { origin, region, addresses } = await endpointOf(credentials);
  const url = new URL(
    `${origin}/${credentials.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`,
  );

  const headers = signRequest({
    method: "PUT",
    url,
    headers: {
      host: url.host,
      "content-type": contentType,
      "content-length": String(sizeBytes),
    },
    payloadHash: checksum,
    credentials,
    region,
    now: new Date(),
  });

  const response = await requestS3({
    url,
    method: "PUT",
    headers,
    bodyStream: fs.createReadStream(filePath),
    timeoutMs: UPLOAD_TIMEOUT_MS,
    addresses,
  });
  ensureOk(response, "Upload to object storage");

  logger.info({ key, sizeBytes }, "Backup uploaded to object storage");
  return { key, location: `${url.origin}${url.pathname}` };
}

/**
 * List object keys under a prefix.
 *
 * One page only, capped at `maxKeys` (default 1,000, the most S3 returns per
 * response). Callers that need a full listing page with continuation tokens;
 * nothing in this app does — retention deletes by recorded key, never by
 * listing — so an unbounded list is not something this function offers.
 *
 * @param {object} params
 * @param {object} params.credentials
 * @param {string} params.prefix
 * @param {number} [params.maxKeys] 1–1000, default 1000
 * @returns {Promise<{key: string, lastModified: Date}[]>}
 */
export async function listObjects({ credentials, prefix, maxKeys }) {
  const { origin, region, addresses } = await endpointOf(credentials);
  const limit = Math.min(
    Math.max(Number(maxKeys) || MAX_LIST_KEYS, 1),
    MAX_LIST_KEYS,
  );
  const url = new URL(`${origin}/${credentials.bucket}`);
  url.searchParams.set("list-type", "2");
  url.searchParams.set("max-keys", String(limit));
  if (prefix) url.searchParams.set("prefix", prefix);

  const headers = signRequest({
    method: "GET",
    url,
    headers: { host: url.host },
    payloadHash: sha256Hex(""),
    credentials,
    region,
    now: new Date(),
  });

  const body = ensureOk(
    await requestS3({
      url,
      method: "GET",
      headers,
      timeoutMs: REQUEST_TIMEOUT_MS,
      addresses,
    }),
    "List objects",
  );

  // The response is XML. A regex over <Contents> is enough for two fields and
  // avoids an XML parser dependency for the only place this app reads XML.
  const results = [];
  for (const match of body.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const chunk = match[1];
    const key = /<Key>([^<]*)<\/Key>/.exec(chunk)?.[1];
    const modified = /<LastModified>([^<]*)<\/LastModified>/.exec(chunk)?.[1];
    if (key) results.push({ key, lastModified: new Date(modified) });
  }
  return results;
}

/**
 * @param {object} params
 * @param {object} params.credentials
 * @param {string} params.key
 * @returns {Promise<void>}
 */
export async function deleteObject({ credentials, key }) {
  const { origin, region, addresses } = await endpointOf(credentials);
  const url = new URL(
    `${origin}/${credentials.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`,
  );

  const headers = signRequest({
    method: "DELETE",
    url,
    headers: { host: url.host },
    payloadHash: sha256Hex(""),
    credentials,
    region,
    now: new Date(),
  });

  ensureOk(
    await requestS3({
      url,
      method: "DELETE",
      headers,
      timeoutMs: REQUEST_TIMEOUT_MS,
      addresses,
    }),
    "Delete object",
  );
}

/**
 * Cheapest call that proves the credentials and bucket are usable, for the
 * "Test connection" button — a listing with `max-keys=1` reads nothing of
 * consequence and needs the same permissions the backup will.
 *
 * @param {object} credentials
 * @returns {Promise<{ok: true, detail: string}>}
 */
export async function testConnection(credentials) {
  const { origin, region, addresses } = await endpointOf(credentials);
  const url = new URL(`${origin}/${credentials.bucket}`);
  url.searchParams.set("list-type", "2");
  url.searchParams.set("max-keys", "1");

  const headers = signRequest({
    method: "GET",
    url,
    headers: { host: url.host },
    payloadHash: sha256Hex(""),
    credentials,
    region,
    now: new Date(),
  });

  ensureOk(
    await requestS3({
      url,
      method: "GET",
      headers,
      timeoutMs: REQUEST_TIMEOUT_MS,
      addresses,
    }),
    "Bucket check",
  );
  return { ok: true, detail: `Bucket "${credentials.bucket}" is reachable` };
}

export default { uploadObject, listObjects, deleteObject, testConnection };

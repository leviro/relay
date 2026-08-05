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
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { createLogger } from "../../lib/logger.js";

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
 * The endpoint and host a request goes to.
 *
 * Path-style addressing (`https://host/bucket/key`) is used throughout: R2,
 * MinIO and every other S3-compatible service support it, while virtual-host
 * style needs per-provider DNS assumptions.
 *
 * @param {object} credentials
 * @returns {{origin: string, region: string}}
 */
function endpointOf(credentials) {
  const region = credentials.region || "auto";
  if (credentials.endpoint) {
    const raw = credentials.endpoint.startsWith("http")
      ? credentials.endpoint
      : `https://${credentials.endpoint}`;
    return { origin: new URL(raw).origin, region };
  }
  return { origin: `https://s3.${region}.amazonaws.com`, region };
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
 * @param {Response} response
 * @param {string} what
 * @returns {Promise<string>} the response body, for callers that parse it
 * @throws with the provider's own error text, which is far more useful than
 *   a bare status code when a bucket name or region is wrong
 */
async function ensureOk(response, what) {
  if (response.ok) return response.text();
  const body = await response.text().catch(() => "");
  const detail =
    /<Message>([^<]+)<\/Message>/.exec(body)?.[1] || body.slice(0, 300);
  throw new Error(
    `${what} failed (${response.status})${detail ? `: ${detail}` : ""}`,
  );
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
  const { origin, region } = endpointOf(credentials);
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

  const response = await fetch(url, {
    method: "PUT",
    headers,
    body: fs.createReadStream(filePath),
    // Node's fetch needs to be told a stream body is not being duplexed.
    duplex: "half",
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  await ensureOk(response, "Upload to object storage");

  logger.info({ key, sizeBytes }, "Backup uploaded to object storage");
  return { key, location: `${url.origin}${url.pathname}` };
}

/**
 * List object keys under a prefix.
 *
 * @param {object} params
 * @param {object} params.credentials
 * @param {string} params.prefix
 * @returns {Promise<{key: string, lastModified: Date}[]>}
 */
export async function listObjects({ credentials, prefix }) {
  const { origin, region } = endpointOf(credentials);
  const url = new URL(`${origin}/${credentials.bucket}`);
  url.searchParams.set("list-type", "2");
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

  const body = await ensureOk(
    await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  const { origin, region } = endpointOf(credentials);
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

  await ensureOk(
    await fetch(url, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  const { origin, region } = endpointOf(credentials);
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

  await ensureOk(
    await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
    "Bucket check",
  );
  return { ok: true, detail: `Bucket "${credentials.bucket}" is reachable` };
}

export default { uploadObject, listObjects, deleteObject, testConnection };

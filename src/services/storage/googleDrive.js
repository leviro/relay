/**
 * Google Drive backup destination.
 *
 * Drive is the one provider here that cannot be configured with a static key:
 * it needs OAuth. The flow the app implements is the standard installed-app
 * one — the operator creates an OAuth client in their own Google Cloud
 * project, the app sends them to Google's consent screen, and the code that
 * comes back is exchanged once for a **refresh token**. That refresh token is
 * the stored credential (encrypted, like every other secret here); access
 * tokens are minted from it per run and never persisted, because they expire
 * in an hour and re-minting is a single request.
 *
 * `drive.file` scope, not `drive`: it grants access only to files this app
 * itself created, so a leaked token cannot read the rest of the operator's
 * Drive.
 *
 * Uploads use the resumable endpoint. A multipart upload would have to hold
 * the whole archive in memory to build the request body; resumable takes a
 * session URL and a single streamed PUT with a declared length.
 */

import fs from "node:fs";
import { createLogger } from "../../lib/logger.js";

const logger = createLogger("google-drive");

/**
 * Deadlines for every outbound call. Without one, a Drive endpoint that stops
 * answering pins a worker slot until BullMQ declares the job stalled and runs
 * the whole backup a second time.
 */
const REQUEST_TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 60 * 60_000;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FILES_URL = "https://www.googleapis.com/drive/v3/files";
const UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME = "application/vnd.google-apps.folder";

/**
 * Where Google sends the operator back to. Registered as an authorised
 * redirect URI on their OAuth client, so it has to be derivable identically
 * on both the "start" and "finish" halves of the flow.
 *
 * @param {string} baseUrl e.g. "https://relay.example.com"
 * @returns {string}
 */
export function redirectUri(baseUrl) {
  return `${String(baseUrl).replace(/\/+$/, "")}/api/backups/oauth/google/callback`;
}

/**
 * The consent-screen URL to send the operator to.
 *
 * `access_type=offline` plus `prompt=consent` is what makes Google return a
 * refresh token — without both, a re-authorisation of an already-granted
 * client comes back with an access token only, and the backup breaks an hour
 * later.
 *
 * @param {object} params
 * @param {string} params.clientId
 * @param {string} params.baseUrl
 * @param {string} params.state opaque value echoed back, to tie the callback
 *   to the destination being configured
 * @returns {string}
 */
export function authorizationUrl({ clientId, baseUrl, state }) {
  const url = new URL(AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri(baseUrl));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", DRIVE_SCOPE);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", state);
  return url.toString();
}

/**
 * @param {Response} response
 * @param {string} what
 * @returns {Promise<object>}
 */
async function json(response, what) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail =
      body?.error?.message ||
      body?.error_description ||
      body?.error ||
      `HTTP ${response.status}`;
    throw new Error(`${what} failed: ${detail}`);
  }
  return body;
}

/**
 * Exchange the one-time authorisation code for a refresh token.
 *
 * @param {object} params
 * @param {string} params.clientId
 * @param {string} params.clientSecret
 * @param {string} params.code
 * @param {string} params.baseUrl
 * @returns {Promise<{refreshToken: string, accessToken: string}>}
 */
export async function exchangeCode({ clientId, clientSecret, code, baseUrl }) {
  const body = await json(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri(baseUrl),
      }),
    }),
    "Google authorization",
  );

  if (!body.refresh_token) {
    throw new Error(
      "Google did not return a refresh token. Remove this app from the account's third-party access and authorise again.",
    );
  }
  return { refreshToken: body.refresh_token, accessToken: body.access_token };
}

/**
 * @param {object} credentials `{clientId, clientSecret, refreshToken}`
 * @returns {Promise<string>} a fresh access token
 */
async function accessToken(credentials) {
  const body = await json(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: new URLSearchParams({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        refresh_token: credentials.refreshToken,
        grant_type: "refresh_token",
      }),
    }),
    "Google token refresh",
  );
  return body.access_token;
}

/**
 * Resolve (creating as needed) a chain of folders under `parentId`.
 *
 * Drive has no paths — a "folder" is a file whose parent is another file — so
 * `a/b/c` becomes three lookups. Each level is searched first so a re-run
 * lands in the same folder instead of creating a second one with the same
 * name, which Drive happily allows.
 *
 * @param {string} token
 * @param {string} folderPath `/`-separated, possibly empty
 * @param {string} rootId
 * @returns {Promise<string>} the deepest folder's id
 */
function driveQueryLiteral(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function ensureFolderPath(token, folderPath, rootId) {
  let parentId = rootId || "root";
  for (const segment of folderPath.split("/").filter(Boolean)) {
    const query = [
      `name = '${driveQueryLiteral(segment)}'`,
      `mimeType = '${FOLDER_MIME}'`,
      `'${driveQueryLiteral(parentId)}' in parents`,
      "trashed = false",
    ].join(" and ");

    const url = new URL(FILES_URL);
    url.searchParams.set("q", query);
    url.searchParams.set("fields", "files(id,name)");
    url.searchParams.set("pageSize", "1");

    const found = await json(
      await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }),
      "Google Drive folder lookup",
    );

    if (found.files?.length) {
      parentId = found.files[0].id;
      continue;
    }

    const created = await json(
      await fetch(FILES_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        body: JSON.stringify({
          name: segment,
          mimeType: FOLDER_MIME,
          parents: [parentId],
        }),
      }),
      "Google Drive folder creation",
    );
    parentId = created.id;
  }
  return parentId;
}

/**
 * Upload a local file to Drive.
 *
 * @param {object} params
 * @param {object} params.credentials `{clientId, clientSecret, refreshToken, folderId?}`
 * @param {string} params.folderPath `/`-separated folders under the root
 * @param {string} params.fileName
 * @param {string} params.filePath
 * @param {number} params.sizeBytes
 * @param {string} [params.contentType]
 * @returns {Promise<{key: string, location: string}>}
 */
export async function uploadFile({
  credentials,
  folderPath,
  fileName,
  filePath,
  sizeBytes,
  contentType = "application/gzip",
}) {
  const token = await accessToken(credentials);
  const parentId = await ensureFolderPath(
    token,
    folderPath,
    credentials.folderId,
  );

  const initUrl = new URL(UPLOAD_URL);
  initUrl.searchParams.set("uploadType", "resumable");
  initUrl.searchParams.set("fields", "id,name,webViewLink");

  const init = await fetch(initUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Type": contentType,
      "X-Upload-Content-Length": String(sizeBytes),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({ name: fileName, parents: [parentId] }),
  });
  if (!init.ok) await json(init, "Google Drive upload start");

  const sessionUrl = init.headers.get("location");
  if (!sessionUrl) {
    throw new Error("Google Drive did not return an upload session URL");
  }

  const uploaded = await json(
    await fetch(sessionUrl, {
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(sizeBytes),
      },
      body: fs.createReadStream(filePath),
      duplex: "half",
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    }),
    "Google Drive upload",
  );

  logger.info(
    { fileId: uploaded.id, fileName, sizeBytes },
    "Backup uploaded to Google Drive",
  );
  return {
    key: uploaded.id,
    location:
      uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}`,
  };
}

/**
 * Files this app created under a folder path, newest first.
 *
 * The `drive.file` scope means this only ever sees the app's own files, so a
 * retention sweep cannot touch anything the operator put there themselves.
 *
 * @param {object} params
 * @param {object} params.credentials
 * @param {string} params.folderPath
 * @returns {Promise<{key: string, name: string, createdTime: Date}[]>}
 */
export async function listFiles({ credentials, folderPath }) {
  const token = await accessToken(credentials);
  const parentId = await ensureFolderPath(
    token,
    folderPath,
    credentials.folderId,
  );

  const url = new URL(FILES_URL);
  url.searchParams.set(
    "q",
    `'${parentId}' in parents and mimeType != '${FOLDER_MIME}' and trashed = false`,
  );
  url.searchParams.set("fields", "files(id,name,createdTime)");
  url.searchParams.set("orderBy", "createdTime desc");
  url.searchParams.set("pageSize", "200");

  const body = await json(
    await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
    "Google Drive listing",
  );
  return (body.files || []).map((file) => ({
    key: file.id,
    name: file.name,
    createdTime: new Date(file.createdTime),
  }));
}

/**
 * @param {object} params
 * @param {object} params.credentials
 * @param {string} params.key the Drive file id
 * @returns {Promise<void>}
 */
export async function deleteFile({ credentials, key }) {
  const token = await accessToken(credentials);
  const response = await fetch(`${FILES_URL}/${encodeURIComponent(key)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  // 404 means it is already gone, which is the state we wanted anyway.
  if (!response.ok && response.status !== 404) {
    await json(response, "Google Drive delete");
  }
}

/**
 * @param {object} credentials
 * @returns {Promise<{ok: true, detail: string}>}
 */
export async function testConnection(credentials) {
  const token = await accessToken(credentials);
  const body = await json(
    await fetch("https://www.googleapis.com/drive/v3/about?fields=user", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }),
    "Google Drive check",
  );
  return {
    ok: true,
    detail: `Authorised as ${body.user?.emailAddress || "the connected account"}`,
  };
}

export default {
  DRIVE_SCOPE,
  redirectUri,
  authorizationUrl,
  exchangeCode,
  uploadFile,
  listFiles,
  deleteFile,
  testConnection,
};

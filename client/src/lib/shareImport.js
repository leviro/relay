/**
 * Turning a shared payload into something a page can use.
 *
 * Both destinations need the same three answers — what text was shared, which
 * files survive the server's limits, and what kind of message that adds up to
 * — so they are answered once here rather than twice, slightly differently, in
 * Share and Compose.
 */

import { checkUpload } from "./uploadLimits.js";

/**
 * The text a share amounts to.
 *
 * Sharing apps do not agree on which field carries what. A browser puts the
 * page title in `title` and the address in `url`; a notes app puts the whole
 * thing in `text` and often repeats the link inside it. Concatenating blindly
 * produces the link twice, so the duplicate is dropped, and the title is only
 * used when it is all there is.
 *
 * @param {{title?: string, text?: string, url?: string}} share
 * @returns {string}
 */
export function shareText(share) {
  if (!share) return "";
  const text = (share.text || "").trim();
  const url = (share.url || "").trim();
  const title = (share.title || "").trim();

  const parts = [];
  if (text) parts.push(text);
  if (url && !text.includes(url)) parts.push(url);
  if (parts.length === 0 && title) parts.push(title);
  return parts.join("\n");
}

/**
 * Split shared files into the ones that can be uploaded and the ones that
 * cannot, using the server's own limits.
 *
 * @param {File[]} files
 * @param {object | null} limits from `fetchUploadLimits()`
 * @returns {Promise<{ accepted: object[], rejected: object[] }>}
 */
export async function partitionShareFiles(files, limits) {
  const accepted = [];
  const rejected = [];
  for (const [index, file] of (files || []).entries()) {
    const verdict = await checkUpload(file, limits);
    // A stable key for React: two shared files can genuinely have the same
    // name and size, so the position in the payload is part of the identity.
    const row = { uid: `${index}-${file.name}-${file.size}`, file, ...verdict };
    (verdict.ok ? accepted : rejected).push(row);
  }
  return { accepted, rejected };
}

/**
 * Which Compose message type a set of files adds up to.
 *
 * One file is whatever it is. Several images (or images and clips together)
 * are an album, which is how WhatsApp and Telegram both group them; anything
 * more mixed than that has to go as documents, because there is no message
 * type that carries a PDF and a song side by side.
 *
 * @param {string[]} types resolved mime types, in order
 * @returns {"image"|"video"|"audio"|"document"|"album"}
 */
export function messageTypeForFiles(types) {
  const list = types || [];
  if (list.length === 0) return "document";

  const kindOf = (type) => {
    if (type.startsWith("image/")) return "image";
    if (type.startsWith("video/")) return "video";
    if (type.startsWith("audio/")) return "audio";
    return "document";
  };
  const kinds = list.map(kindOf);

  if (kinds.length === 1) return kinds[0];
  if (kinds.every((kind) => kind === "image" || kind === "video"))
    return "album";
  if (kinds.every((kind) => kind === kinds[0]) && kinds[0] === "audio")
    // Several audio files have no album equivalent on either platform.
    return "document";
  return "document";
}

export default { shareText, partitionShareFiles, messageTypeForFiles };

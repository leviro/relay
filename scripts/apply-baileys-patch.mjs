/**
 * Preserve the newsletter plaintext-media download support used by this
 * project while consuming the reproducible Baileys package from npm.
 *
 * The patch is intentionally exact and fails loudly when upstream changes the
 * affected code, so an upgrade cannot silently ship without review.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const targetPath = path.join(
  projectRoot,
  "node_modules/baileys/lib/Utils/messages-media.js",
);

const replacements = [
  {
    before: "import { pipeline, Readable, Transform } from 'stream';",
    after:
      "import { PassThrough, pipeline, Readable, Transform } from 'stream';",
  },
  {
    before: `    if (!downloadUrl) {
        throw invalidMediaUrl('No valid media URL or directPath present in message');
    }
    const keys = await getMediaKeys(mediaKey, type);`,
    after: `    if (!downloadUrl) {
        throw invalidMediaUrl('No valid media URL or directPath present in message');
    }
    // Newsletter media is uploaded in the clear and therefore has no media key.
    if (!mediaKey) {
        return downloadPlaintextContent(downloadUrl, opts);
    }
    const keys = await getMediaKeys(mediaKey, type);`,
  },
  {
    before: `    const keys = await getMediaKeys(mediaKey, type);
    return downloadEncryptedContent(downloadUrl, keys, opts);
};
/** WhatsApp media ends with the first 10 bytes of HMAC-SHA256(macKey, iv || ciphertext) */`,
    after: `    const keys = await getMediaKeys(mediaKey, type);
    return downloadEncryptedContent(downloadUrl, keys, opts);
};
const getDownloadHeaders = (headersInit) => ({
    ...(headersInit
        ? Array.isArray(headersInit)
            ? Object.fromEntries(headersInit)
            : headersInit
        : {}),
    Origin: DEFAULT_ORIGIN
});
/**
 * Downloads plaintext newsletter media without trying to derive encryption keys.
 */
export const downloadPlaintextContent = async (downloadUrl, { startByte, endByte, options } = {}) => {
    const headers = getDownloadHeaders(options?.headers);
    if (typeof startByte === 'number' || typeof endByte === 'number') {
        headers.Range = \`bytes=\${startByte || 0}-\${typeof endByte === 'number' ? endByte : ''}\`;
    }
    const initialHost = new URL(downloadUrl).host;
    const fetched = await getHttpStream(downloadUrl, {
        ...(options || {}),
        headers,
        isAllowedRedirect: next => next.protocol === 'https:' &&
            !next.username &&
            !next.password &&
            (next.host === initialHost || (!next.port && isWhatsAppMediaHost(next.hostname)))
    });
    return fetched.pipe(new PassThrough(), { end: true });
};
/** WhatsApp media ends with the first 10 bytes of HMAC-SHA256(macKey, iv || ciphertext) */`,
  },
  {
    before: `    const headersInit = options?.headers ? options.headers : undefined;
    const headers = {
        ...(headersInit
            ? Array.isArray(headersInit)
                ? Object.fromEntries(headersInit)
                : headersInit
            : {}),
        Origin: DEFAULT_ORIGIN
    };`,
    after: "    const headers = getDownloadHeaders(options?.headers);",
  },
];

let source;
try {
  source = await fs.readFile(targetPath, "utf8");
} catch (error) {
  if (error.code === "ENOENT") {
    throw new Error(
      "Baileys is not installed; cannot apply the newsletter media patch",
    );
  }
  throw error;
}

if (source.includes("export const downloadPlaintextContent")) {
  console.log("Baileys newsletter media patch already applied");
  process.exit(0);
}

for (const { before, after } of replacements) {
  if (!source.includes(before)) {
    throw new Error(
      "Baileys changed near the newsletter media patch; review the upstream package before upgrading",
    );
  }
  source = source.replace(before, after);
}

await fs.writeFile(targetPath, source);
console.log("Applied Baileys newsletter media patch");

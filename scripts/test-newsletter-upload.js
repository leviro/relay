/**
 * Newsletter (channel) media send test — raw `/newsletter/newsletter-*` upload.
 *
 * Baileys rc14 uploads newsletter media to `/mms/<type>` (Utils/messages-media.ts
 * `getWAUploadToServer` → MEDIA_PATH_MAP). That produces an encrypted-media
 * handle, and the server rejects the resulting plaintext newsletter stanza with
 * `<ack ... error='479'/>` (smax-invalid). whatsmeow uploads channel media to
 * `/newsletter/newsletter-<type>/<token>` instead — this script reproduces that
 * path end-to-end so we can confirm it before wiring it into the app.
 *
 * Usage (stop the worker first — two processes cannot share the Signal store):
 *
 *   node scripts/test-newsletter-upload.js <mediaPath> [jid]
 */

import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import makeWASocket, {
  encodeNewsletterMessage,
  fetchLatestBaileysVersion,
  generateMessageIDV2,
  makeCacheableSignalKeyStore,
} from "baileys";
import pino from "pino";

import { connectMongoDB } from "../src/config/mongoose.js";
import { useMongoDBAuthState } from "../src/services/baileys_auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const DEFAULT_ORIGIN = "https://web.whatsapp.com";

const argMediaPath = process.argv[2];
const jid = process.argv[3] || "120363410475010837@newsletter";

if (!argMediaPath) {
  console.error(
    "Usage: node scripts/test-newsletter-upload.js <mediaPath> [jid]",
  );
  process.exit(1);
}

const mediaPath = path.isAbsolute(argMediaPath)
  ? argMediaPath
  : path.join(PROJECT_ROOT, argMediaPath);

if (!fs.existsSync(mediaPath)) {
  console.error(`File not found: ${mediaPath}`);
  process.exit(1);
}

const KINDS = {
  ".jpg": ["image", "image/jpeg"],
  ".jpeg": ["image", "image/jpeg"],
  ".png": ["image", "image/png"],
  ".webp": ["image", "image/webp"],
  ".mp4": ["video", "video/mp4"],
  ".mov": ["video", "video/quicktime"],
  ".webm": ["video", "video/webm"],
  ".mp3": ["audio", "audio/mpeg"],
  ".ogg": ["audio", "audio/ogg; codecs=opus"],
  ".m4a": ["audio", "audio/mp4"],
  ".pdf": ["document", "application/pdf"],
};

const ext = path.extname(mediaPath).toLowerCase();
if (!KINDS[ext]) {
  console.error(`Unsupported extension: ${ext}`);
  process.exit(1);
}
const [kind, mimetype] = KINDS[ext];

/**
 * Upload a file to the newsletter media endpoint, unencrypted.
 * Mirrors whatsmeow's rawUpload(newsletter=true).
 */
async function uploadNewsletterMedia(sock, filePath, mediaType, logger) {
  const conn = await sock.refreshMediaConn(false);
  const body = await fs.promises.readFile(filePath);
  const fileSha256 = crypto.createHash("sha256").update(body).digest();
  // whatsmeow uses base64.URLEncoding (URL-safe alphabet, padding kept)
  const token = fileSha256
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const hosts = conn.hosts.map((h) => h.hostname);
  let lastErr;

  for (const hostname of hosts) {
    const url =
      `https://${hostname}/newsletter/newsletter-${mediaType}/${encodeURIComponent(token)}` +
      `?auth=${encodeURIComponent(conn.auth)}&token=${encodeURIComponent(token)}`;
    logger.info(
      `uploading to ${hostname} → /newsletter/newsletter-${mediaType}`,
    );
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          Origin: DEFAULT_ORIGIN,
        },
        body,
      });
      const text = await res.text();
      logger.info(`HTTP ${res.status} ${text.slice(0, 400)}`);
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        continue;
      }
      const json = JSON.parse(text);
      if (!json.url && !json.direct_path) {
        lastErr = new Error(
          `upload response missing url: ${text.slice(0, 200)}`,
        );
        continue;
      }
      return {
        mediaUrl: json.url,
        directPath: json.direct_path,
        handle: json.handle,
        fileSha256,
        fileLength: body.length,
      };
    } catch (err) {
      lastErr = err;
      logger.warn(`upload to ${hostname} failed: ${err.message}`);
    }
  }
  throw lastErr || new Error("newsletter upload failed on all hosts");
}

async function main() {
  await connectMongoDB();
  const { state, saveCreds } = await useMongoDBAuthState();
  if (!state.creds?.me?.id) {
    console.error("No paired credentials in MongoDB.");
    process.exit(1);
  }

  const { version } = await fetchLatestBaileysVersion();
  const logger = pino({ level: "info", transport: { target: "pino-pretty" } });

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "error" })),
    },
    logger: pino({ level: "error" }),
    browser: ["Leviro Relay TEST", "Chrome", "120.0.0"],
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on("creds.update", saveCreds);

  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Connect timeout")),
      30_000,
    );
    sock.ev.on("connection.update", (u) => {
      if (u.connection === "open") {
        clearTimeout(timer);
        resolve();
      }
      if (u.connection === "close") {
        clearTimeout(timer);
        reject(u.lastDisconnect?.error || new Error("Connection closed"));
      }
    });
  });
  logger.info("connected");

  const up = await uploadNewsletterMedia(sock, mediaPath, kind, logger);
  logger.info(
    {
      mediaUrl: up.mediaUrl?.slice(0, 90),
      directPath: up.directPath,
      handle: up.handle,
    },
    "upload ok",
  );

  const common = {
    url: up.mediaUrl,
    directPath: up.directPath,
    mimetype,
    fileSha256: up.fileSha256,
    fileLength: up.fileLength,
  };

  let message;
  if (kind === "image") {
    message = {
      imageMessage: { ...common, caption: `raw newsletter upload test` },
    };
  } else if (kind === "video") {
    message = {
      videoMessage: { ...common, caption: `raw newsletter upload test` },
    };
  } else if (kind === "audio") {
    message = { audioMessage: { ...common, ptt: false, seconds: 30 } };
  } else {
    message = {
      documentMessage: { ...common, fileName: path.basename(mediaPath) },
    };
  }

  const messageId = generateMessageIDV2(sock.user?.id);

  // Watch the server's ack for this stanza
  const ackPromise = new Promise((resolve) => {
    const onNode = (node) => {
      if (node.attrs?.id === messageId) {
        sock.ws.off("CB:ack", onNode);
        resolve(node.attrs);
      }
    };
    sock.ws.on("CB:ack", onNode);
    setTimeout(() => resolve({ timeout: true }), 8000);
  });

  // Build the stanza the way whatsmeow does:
  //   <message to=… id=… type='media' media_id=<upload handle>>
  //     <plaintext mediatype='audio'>…proto bytes…</plaintext>
  //   </message>
  // Baileys cannot express this: its newsletter branch hardcodes the plaintext
  // node's attrs to {} and never sets media_id, so we emit the node directly.
  await sock.sendNode({
    tag: "message",
    attrs: {
      to: jid,
      id: messageId,
      type: "media",
      ...(up.handle ? { media_id: up.handle } : {}),
    },
    content: [
      {
        tag: "plaintext",
        attrs: { mediatype: kind },
        content: encodeNewsletterMessage(message),
      },
    ],
  });
  logger.info(`sent node ${messageId} (media_id: ${up.handle})`);

  const ack = await ackPromise;
  if (ack.error) {
    logger.error({ ack }, "SERVER REJECTED");
  } else {
    logger.info({ ack }, "SERVER ACCEPTED — check the channel");
  }

  sock.end();
  process.exit(0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});

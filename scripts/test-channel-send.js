/**
 * Isolated newsletter-channel send test.
 *
 * Usage (from project root, while the main worker is STOPPED to avoid
 * fighting over the WhatsApp session):
 *
 *   node scripts/test-channel-send.js <imagePath> [jid]
 *
 *   imagePath  — path to an image/video/audio in ./uploads
 *   jid        — defaults to the channel in the prompt
 *
 * The script:
 *   1. Connects to MongoDB and loads the existing Baileys auth state.
 *   2. Opens a Baileys socket with trace logging.
 *   3. Tries TWO strategies back-to-back so we can A/B compare:
 *        A) plain `sock.sendMessage(jid, { image: { url } })`  — the broken path
 *        B) `generateWAMessage` + `sock.relayMessage` with
 *           `additionalAttributes.mediatype`                   — the proposed fix
 *   4. Logs every stanza Baileys sends (trace level) so we can inspect
 *      the on-wire attrs.
 *
 * Stop the worker before running, otherwise both processes will fight
 * over the same Signal key store and connections will drop.
 */

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import makeWASocket, {
  fetchLatestBaileysVersion,
  generateMessageIDV2,
  generateWAMessage,
  isJidNewsletter,
  makeCacheableSignalKeyStore,
} from "baileys";
import pino from "pino";

import { connectMongoDB } from "../src/config/mongoose.js";
import { useMongoDBAuthState } from "../src/services/baileys_auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

// ─────────────── CLI args ───────────────
const DEFAULT_JID = "120363410475010837@newsletter";
const argMediaPath = process.argv[2];
const argJid = process.argv[3] || DEFAULT_JID;

if (!argMediaPath) {
  console.error(
    "Usage: node scripts/test-channel-send.js <mediaPath> [jid]\n" +
      "Example: node scripts/test-channel-send.js uploads/0ca5d395-a20b-42c7-9f79-34366ec2e524.png",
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

// ─────────────── Helpers ───────────────
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp"]);
const VIDEO_EXTS = new Set([".mp4", ".mkv", ".avi", ".mov", ".webm"]);
const AUDIO_EXTS = new Set([".mp3", ".m4a", ".ogg", ".opus", ".wav"]);

function detectKind(p) {
  const ext = path.extname(p).toLowerCase();
  if (IMAGE_EXTS.has(ext))
    return {
      kind: "image",
      mimetype: `image/${ext.slice(1).replace("jpg", "jpeg")}`,
    };
  if (VIDEO_EXTS.has(ext)) return { kind: "video", mimetype: "video/mp4" };
  if (AUDIO_EXTS.has(ext)) return { kind: "audio", mimetype: "audio/mpeg" };
  throw new Error(`Unknown media type: ${ext}`);
}

function detectMediaType(message) {
  if (!message) return null;
  const m =
    message.deviceSentMessage?.message ||
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message;
  if (m.imageMessage) return "image";
  if (m.videoMessage) return m.videoMessage.gifPlayback ? "gif" : "video";
  if (m.audioMessage) return m.audioMessage.ptt ? "ptt" : "audio";
  if (m.documentMessage) return "document";
  if (m.stickerMessage) return "sticker";
  return null;
}

// Pretty separator for log readability
function banner(label) {
  console.log(`\n${"═".repeat(70)}\n  ${label}\n${"═".repeat(70)}`);
}

// ─────────────── Main ───────────────
async function main() {
  banner(`Test: ${path.basename(mediaPath)} → ${argJid}`);

  if (!isJidNewsletter(argJid)) {
    console.warn(`WARN: ${argJid} is not a newsletter JID — proceeding anyway`);
  }

  await connectMongoDB();
  console.log("MongoDB connected");

  const { state, saveCreds } = await useMongoDBAuthState();
  if (!state.creds?.me?.id) {
    console.error(
      "No paired WhatsApp credentials found in MongoDB. Pair the session via the app first.",
    );
    process.exit(1);
  }
  console.log(`Loaded credentials for ${state.creds.me.id}`);

  const { version } = await fetchLatestBaileysVersion();
  console.log(`Baileys version: ${version.join(".")}`);

  // Use trace-level logger so we see every outgoing stanza
  const baileysLogger = pino({
    level: "trace",
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        singleLine: false,
      },
    },
  });

  const sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileysLogger),
    },
    printQRInTerminal: false,
    logger: baileysLogger,
    browser: ["WA Scheduler TEST", "Chrome", "120.0.0"],
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
    markOnlineOnConnect: false,
  });

  sock.ev.on("creds.update", saveCreds);

  // Wait for connection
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
  console.log("Connected to WhatsApp");

  const { kind, mimetype } = detectKind(mediaPath);
  const buildContent = () => {
    const base = {
      [kind]: { url: mediaPath },
      mimetype,
      caption: `Test ${kind} — ${path.basename(mediaPath)}`,
    };
    if (kind === "audio") {
      base.ptt = false;
      base.seconds = 5;
    }
    return base;
  };

  // ─────────────── Strategy A: plain sock.sendMessage ───────────────
  banner(
    "Strategy A — plain sock.sendMessage (expected: media missing on channel)",
  );
  try {
    const resA = await sock.sendMessage(argJid, buildContent());
    console.log(
      "[A] sendMessage returned key:",
      JSON.stringify(resA?.key, null, 2),
    );
  } catch (err) {
    console.error("[A] FAILED:", err);
  }

  // Small delay between sends
  await new Promise((r) => setTimeout(r, 3000));

  // ─────────────── Strategy B: generateWAMessage + relayMessage with mediatype ───────────────
  banner(
    "Strategy B — generateWAMessage + sock.relayMessage with additionalAttributes.mediatype",
  );
  try {
    const userJid = sock.user?.id;
    const messageId = generateMessageIDV2(userJid);
    const fullMsg = await generateWAMessage(argJid, buildContent(), {
      logger: baileysLogger,
      userJid,
      upload: sock.waUploadToServer,
      mediaCache: undefined,
      options: {},
      messageId,
    });

    const mediaType = detectMediaType(fullMsg.message);
    console.log("[B] detected mediatype:", mediaType);
    console.log("[B] fullMsg.message keys:", Object.keys(fullMsg.message));
    const inner =
      fullMsg.message.imageMessage ||
      fullMsg.message.videoMessage ||
      fullMsg.message.audioMessage;
    if (inner) {
      console.log("[B] inner media fields:", {
        url: `${inner.url?.slice(0, 80)}...`,
        directPath: inner.directPath,
        fileSha256: inner.fileSha256 ? "<Buffer>" : null,
        fileLength: inner.fileLength?.toString?.() || inner.fileLength,
        mediaKey: inner.mediaKey ? "<Buffer>" : null,
      });
    }

    const additionalAttributes = {};
    if (mediaType) additionalAttributes.mediatype = mediaType;
    console.log("[B] additionalAttributes:", additionalAttributes);

    await sock.relayMessage(argJid, fullMsg.message, {
      messageId: fullMsg.key.id,
      additionalAttributes,
    });
    console.log("[B] relayMessage returned (msgId:", fullMsg.key.id, ")");
  } catch (err) {
    console.error("[B] FAILED:", err);
  }

  // Give Baileys a moment to flush the WS frame
  await new Promise((r) => setTimeout(r, 4000));

  banner("Done. Check the channel on a recipient device.");
  console.log("Closing socket...");
  try {
    sock.end();
  } catch {
    /* ignore */
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});

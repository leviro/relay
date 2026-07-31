/**
 * End-to-end check of the real service functions against a channel JID.
 *
 * Exercises src/services/whatsapp.js (sendViaSocket → newsletter path),
 * not a hand-rolled socket. Stop the worker before running.
 *
 *   node scripts/test-service-channel.js <mediaPath> [jid]
 */

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

import { connectMongoDB } from "../src/config/mongoose.js";
import {
  isConnected,
  sendAudioMessage,
  sendDocumentMessage,
  sendImageMessage,
  sendTextMessage,
  sendVideoMessage,
  startConnection,
} from "../src/services/whatsapp.js";

const mediaPath = process.argv[2];
const jid = process.argv[3] || "120363410475010837@newsletter";

if (!mediaPath || !fs.existsSync(mediaPath)) {
  console.error(
    "Usage: node scripts/test-service-channel.js <mediaPath> [jid]",
  );
  process.exit(1);
}

const ext = path.extname(mediaPath).toLowerCase();
const senders = {
  image: [".jpg", ".jpeg", ".png", ".webp", ".gif"],
  video: [".mp4", ".mov", ".webm", ".mkv"],
  audio: [".mp3", ".ogg", ".m4a", ".wav"],
};
const kind =
  Object.keys(senders).find((k) => senders[k].includes(ext)) || "document";

async function main() {
  await connectMongoDB();
  await startConnection(false);

  for (let i = 0; i < 30 && !isConnected(); i++) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!isConnected()) throw new Error("WhatsApp did not connect in 30s");
  console.log("connected");

  console.log(
    await sendTextMessage(jid, "service test — text").then((m) => m.key),
  );

  const caption = `service test — ${kind}`;
  let res;
  if (kind === "image") res = await sendImageMessage(jid, mediaPath, caption);
  else if (kind === "video")
    res = await sendVideoMessage(jid, mediaPath, caption);
  else if (kind === "audio")
    res = await sendAudioMessage(jid, mediaPath, false);
  else res = await sendDocumentMessage(jid, mediaPath, caption);

  console.log(`${kind} sent:`, res?.key);

  await new Promise((r) => setTimeout(r, 4000));
  process.exit(0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});

/**
 * Album send test against a channel (or any) JID, through the real service.
 *
 * Upstream Baileys sends an album as an empty parent `albumMessage` plus one
 * message per item carrying `albumParentKey`. This drives
 * services/whatsapp.js sendMediaAlbum and watches every server ack so a
 * rejected child (479 / smax-invalid) cannot hide behind a "sent" return.
 *
 * Stop the worker before running.
 *
 *   node scripts/test-service-album.js <media1> <media2> [...] -- [jid]
 */

import "dotenv/config";
import fs from "node:fs";

import { connectMongoDB } from "../src/config/mongoose.js";
import {
  getSocket,
  isConnected,
  sendMediaAlbum,
  startConnection,
} from "../src/services/whatsapp.js";

const argv = process.argv.slice(2);
const sepIndex = argv.indexOf("--");
const mediaPaths = sepIndex === -1 ? argv : argv.slice(0, sepIndex);
const jid =
  (sepIndex === -1 ? null : argv[sepIndex + 1]) ||
  "120363410475010837@newsletter";

if (mediaPaths.length < 2) {
  console.error(
    "Usage: node scripts/test-service-album.js <media1> <media2> [...] -- [jid]",
  );
  process.exit(1);
}
for (const p of mediaPaths) {
  if (!fs.existsSync(p)) {
    console.error(`File not found: ${p}`);
    process.exit(1);
  }
}

async function main() {
  await connectMongoDB();
  await startConnection(false);

  for (let i = 0; i < 30 && !isConnected(); i++) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!isConnected()) throw new Error("WhatsApp did not connect in 30s");
  console.log("connected");

  // Collect every ack the server sends while the album is in flight
  const acks = [];
  const sock = getSocket();
  sock.ws.on("CB:ack", (node) => acks.push(node.attrs));

  const res = await sendMediaAlbum(jid, mediaPaths, "album test — caption");

  console.log("parent key:", res?.key);
  console.log(
    "children keys:",
    res?.albumChildren?.map((c) => c?.key?.id),
  );

  // A channel media message with no jpegThumbnail renders as a grey box with a
  // download button, even though the server accepted the stanza.
  for (const c of res?.albumChildren || []) {
    const m = c?.message?.imageMessage || c?.message?.videoMessage;
    console.log(
      `  ${c?.key?.id} thumb=${m?.jpegThumbnail?.length ?? 0}B ` +
        `dims=${m?.width}x${m?.height}`,
    );
  }

  await new Promise((r) => setTimeout(r, 6000));

  const rejected = acks.filter((a) => a.error);
  console.log(`\nacks: ${acks.length}, rejected: ${rejected.length}`);
  for (const a of acks) {
    console.log(`  ${a.id} ${a.error ? `ERROR ${a.error}` : "ok"}`);
  }
  process.exit(rejected.length ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});

import crypto from "node:crypto";
import { config } from "./config.js";

export const COMMAND_MAX_AGE_MS = 30_000;

function sign(command, timestamp, nonce, data) {
  return crypto
    .createHmac("sha256", config.sessionSecret)
    .update(
      `${command}\n${timestamp}\n${nonce}\n${JSON.stringify(data ?? null)}`,
    )
    .digest("hex");
}

export function createSignedCommand(command, now = Date.now(), data = null) {
  const nonce = crypto.randomUUID();
  return JSON.stringify({
    command,
    timestamp: now,
    nonce,
    data,
    signature: sign(command, now, nonce, data),
  });
}

export function verifySignedCommand(
  rawPayload,
  expectedCommand,
  now = Date.now(),
  maxAgeMs = COMMAND_MAX_AGE_MS,
) {
  try {
    const payload = JSON.parse(rawPayload);
    if (
      payload.command !== expectedCommand ||
      !Number.isSafeInteger(payload.timestamp) ||
      typeof payload.nonce !== "string" ||
      payload.nonce.length < 16 ||
      typeof payload.signature !== "string" ||
      Math.abs(now - payload.timestamp) > maxAgeMs
    ) {
      return null;
    }

    const expected = Buffer.from(
      sign(payload.command, payload.timestamp, payload.nonce, payload.data),
      "hex",
    );
    const received = Buffer.from(payload.signature, "hex");
    if (
      received.length !== expected.length ||
      !crypto.timingSafeEqual(received, expected)
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

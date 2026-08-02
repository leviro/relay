import { describe, expect, test } from "@jest/globals";
import {
  COMMAND_MAX_AGE_MS,
  createSignedCommand,
  verifySignedCommand,
} from "../src/lib/commandAuth.js";

describe("worker command authentication", () => {
  const command = "wa:cmd:refresh";
  const now = 1_800_000_000_000;

  test("accepts a fresh signed command", () => {
    const raw = createSignedCommand(command, now);
    const payload = verifySignedCommand(raw, command, now + 1_000);

    expect(payload).not.toBeNull();
    expect(payload.command).toBe(command);
    expect(payload.nonce).toHaveLength(36);
  });

  test("rejects a command published to a different channel", () => {
    const raw = createSignedCommand(command, now);
    expect(verifySignedCommand(raw, "wa:cmd:logout", now)).toBeNull();
  });

  test("rejects tampered and stale payloads", () => {
    const raw = createSignedCommand(command, now);
    const tampered = JSON.stringify({
      ...JSON.parse(raw),
      command: "wa:cmd:logout",
    });

    expect(verifySignedCommand(tampered, "wa:cmd:logout", now)).toBeNull();
    expect(
      verifySignedCommand(raw, command, now + COMMAND_MAX_AGE_MS + 1),
    ).toBeNull();
  });

  test("binds command data into the signature", () => {
    const raw = createSignedCommand(command, now, { contactIds: ["one"] });
    const tampered = JSON.stringify({
      ...JSON.parse(raw),
      data: { contactIds: ["two"] },
    });

    expect(verifySignedCommand(tampered, command, now)).toBeNull();
  });

  test("supports a wider freshness window for durable queued commands", () => {
    const raw = createSignedCommand(command, now);

    expect(
      verifySignedCommand(raw, command, now + 60_000, 5 * 60_000),
    ).not.toBeNull();
  });
});

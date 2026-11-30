/**
 * Stops libsignal (a Baileys dependency) from printing Signal session objects.
 * libsignal calls console.info("Closing session:", session) and similar, which
 * writes ratchet private keys, root keys and chain keys into the PM2 logs.
 * Any console argument that looks like key material is replaced by a one-line
 * summary of non-secret fields (chain count and timestamps) so the event stays
 * visible in the logs. Auth state in MongoDB is untouched.
 */
const SECRET_KEYS = new Set([
  "privKey",
  "rootKey",
  "chainKey",
  "ephemeralKeyPair",
  "currentRatchet",
  "_chains",
  "privateKey",
  "identityKeyPair",
  "noiseKey",
  "signedIdentityKey",
  "signedPreKey",
  "advSecretKey",
]);
const MAX_DEPTH = 4;

function hasSecretKeys(value, depth = 0, seen = new Set()) {
  if (
    !value ||
    typeof value !== "object" ||
    depth > MAX_DEPTH ||
    seen.has(value)
  )
    return false;
  seen.add(value);
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) return false;
  for (const key of Object.keys(value)) {
    if (SECRET_KEYS.has(key)) return true;
    if (hasSecretKeys(value[key], depth + 1, seen)) return true;
  }
  return false;
}

export function redactSignalArg(arg) {
  if (!hasSecretKeys(arg)) return arg;
  const info = arg.indexInfo || {};
  const chains =
    arg._chains && typeof arg._chains === "object"
      ? Object.keys(arg._chains).length
      : 0;
  const parts = [`chains=${chains}`];
  for (const field of ["created", "used", "closed"]) {
    if (Number.isFinite(info[field])) parts.push(`${field}=${info[field]}`);
  }
  return `[redacted signal key material: ${parts.join(" ")}]`;
}

export function installSignalLogGuard(target = console) {
  if (target.__signalLogGuard) return;
  for (const method of ["log", "info", "warn", "error", "debug"]) {
    const original = target[method].bind(target);
    target[method] = (...args) => original(...args.map(redactSignalArg));
  }
  Object.defineProperty(target, "__signalLogGuard", { value: true });
}

installSignalLogGuard();

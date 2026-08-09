import { cachedRasterImage } from "../lib/profileImage.js";
import { getRetryState } from "./retry.js";

const initialConnectionState = {
  status: "disconnected",
  qr: null,
  phoneNumber: null,
  name: null,
  profileImage: null,
  directorySyncing: false,
  lastConnected: null,
  // {enabled, urlMasked} once a connection has been attempted — the proxy the
  // live socket was built with, set by the worker in createConnection.
  proxy: null,
  // {code, message} when the stored credentials exist but cannot be decrypted.
  // Distinct from `disconnected` with no session: the pairing is still live on
  // the phone, so the page must explain the key rather than offer a QR code.
  authError: null,
};

const initialSyncState = {
  isSyncing: false,
  progress: 0,
  contactsCount: 0,
  chatsCount: 0,
  messagesCount: 0,
  isComplete: false,
};

function sanitizeConnectionState(value = {}) {
  if (!Object.hasOwn(value, "profileImage")) return value;
  return { ...value, profileImage: cachedRasterImage(value.profileImage) };
}

// Exported mutable objects let the Baileys runtime update counters cheaply;
// API code consumes snapshots through the getter functions below.
export const connectionState = { ...initialConnectionState };
export const syncState = { ...initialSyncState };

function replace(target, initial, value) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, initial, value);
}

export function getConnectionState() {
  return {
    ...connectionState,
    profileImage: cachedRasterImage(connectionState.profileImage),
    retry: getRetryState(),
    sync: { ...syncState },
  };
}

export function setConnectionState(partial = {}) {
  Object.assign(connectionState, sanitizeConnectionState(partial));
}

export function replaceConnectionState(value = {}) {
  replace(
    connectionState,
    initialConnectionState,
    sanitizeConnectionState(value),
  );
}

export function setSyncState(partial = {}) {
  Object.assign(syncState, partial);
}

export function replaceSyncState(value = {}) {
  replace(syncState, initialSyncState, value);
}

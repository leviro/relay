/**
 * Request & Job Correlation Context (AsyncLocalStorage)
 *
 * Propagates a single `requestId` across Express handlers, Pino logs, BullMQ
 * job payloads, worker executions, and outbound HTTP calls without threading
 * a context argument through every service function.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";

const storage = new AsyncLocalStorage();

/** Safe printable ASCII characters accepted from an incoming X-Request-Id header. */
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Validate a caller-supplied correlation id or mint a fresh UUIDv4.
 *
 * Rejecting control characters, whitespace, and oversized strings prevents
 * log forging and header injection if an untrusted client supplies `X-Request-Id`.
 *
 * @param {unknown} candidate
 * @returns {string}
 */
export function resolveRequestId(candidate) {
  if (typeof candidate === "string") {
    const trimmed = candidate.trim();
    if (VALID_REQUEST_ID.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

/**
 * Run `fn` inside an AsyncLocalStorage correlation scope.
 *
 * @template T
 * @param {{requestId?: string|null, jobId?: string|null, userId?: string|null, apiKeyId?: string|null}} context
 * @param {() => T} fn
 * @returns {T}
 */
export function runWithRequestContext(context, fn) {
  const store = {};
  if (context?.requestId) store.requestId = String(context.requestId);
  if (context?.jobId) store.jobId = String(context.jobId);
  if (context?.userId) store.userId = String(context.userId);
  if (context?.apiKeyId) store.apiKeyId = String(context.apiKeyId);
  return storage.run(store, fn);
}

/**
 * Current correlation fields for Pino's `mixin`, or `null` outside a scope.
 *
 * @returns {Record<string, string>|null}
 */
export function getRequestContext() {
  const store = storage.getStore();
  if (!store || Object.keys(store).length === 0) return null;
  return { ...store };
}

/**
 * @returns {string|null}
 */
export function getCorrelationId() {
  return storage.getStore()?.requestId ?? null;
}

/**
 * Attach authenticated actor identifiers to the active request scope.
 *
 * @param {{userId?: string|null, apiKeyId?: string|null}} actor
 */
export function setRequestUser(actor) {
  const store = storage.getStore();
  if (!store || !actor) return;
  if (actor.userId) store.userId = String(actor.userId);
  if (actor.apiKeyId) store.apiKeyId = String(actor.apiKeyId);
}

export default {
  resolveRequestId,
  runWithRequestContext,
  getRequestContext,
  getCorrelationId,
  setRequestUser,
};

/**
 * Webhook delivery worker handler.
 *
 * Thin on purpose — the delivery itself lives in `services/webhooks.js` so the
 * "send it now" test button and the queued path go through exactly the same
 * code, including the SSRF re-check and the signature.
 */

import { createLogger } from "../lib/logger.js";
import { deliverWebhook } from "../services/webhooks.js";

const logger = createLogger("webhook-processor");

/**
 * @param {import('bullmq').Job} job
 */
export async function processWebhookJob(job) {
  const attempt = job.attemptsMade + 1;
  const lastAttempt = attempt >= (job.opts.attempts || 1);

  const result = await deliverWebhook(job.data, { attempt, lastAttempt });
  if (result?.skipped) {
    // The endpoint was deleted or switched off between dispatch and delivery.
    // Not a failure — there is nobody left to notify.
    logger.info(
      { deliveryId: job.data?.deliveryId, reason: result.skipped },
      "Webhook delivery skipped",
    );
  }
  return result;
}

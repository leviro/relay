import { CHANNELS } from "../events/channels.js";
import { config } from "../lib/config.js";
import { createLogger } from "../lib/logger.js";
import contactsService from "../services/contacts.js";

const logger = createLogger("contact-validation");

async function publish(publisher, event, jobId, data) {
  await publisher.publish(
    CHANNELS.CONTACT_VALIDATION,
    JSON.stringify({ event, jobId, data }),
  );
}

function validationPause() {
  const jitter = Math.floor(
    Math.random() * (config.whatsapp.contactLookupJitterMs + 1),
  );
  return new Promise((resolve) =>
    setTimeout(resolve, config.whatsapp.contactLookupMinDelayMs + jitter),
  );
}

export async function processContactValidationJob(job, contactIds, publisher) {
  const ids = [...new Set(contactIds)].slice(0, 1000);
  const summary = {
    onWhatsApp: 0,
    notOnWhatsApp: 0,
    invalidNumbers: 0,
    failed: 0,
    total: ids.length,
  };

  await publish(publisher, "validation_started", job.id, {
    total: ids.length,
  });

  for (let index = 0; index < ids.length; index++) {
    const id = ids[index];
    try {
      const result = await contactsService.validateContact(id);
      const validated = result.invalid ? 3 : result.exists ? 1 : 2;
      if (result.invalid) summary.invalidNumbers++;
      else if (result.exists) summary.onWhatsApp++;
      else summary.notOnWhatsApp++;

      await publish(publisher, "contact_validated", job.id, {
        id,
        validated,
        exists: result.exists,
        invalid: Boolean(result.invalid),
      });
    } catch (error) {
      if (/whatsapp is not connected/i.test(error.message)) throw error;
      summary.failed++;
      logger.warn({ err: error, contactId: id }, "Contact validation failed");
      await publish(publisher, "contact_validation_failed", job.id, {
        id,
        message: error.message,
      });
    }

    await publish(publisher, "validation_progress", job.id, {
      current: index + 1,
      total: ids.length,
    });
    // Also on the job itself. The published event only reaches a browser that
    // is connected *right now*; the progress recorded here is what a page
    // opened mid-run, or one whose socket dropped and reconnected, can ask
    // for — which is the difference between "validating…" resuming correctly
    // and the operator having to reload to find out what happened.
    await job.updateProgress?.({ current: index + 1, total: ids.length });
    if (index < ids.length - 1) {
      await validationPause();
    }
  }

  await publish(publisher, "validation_complete", job.id, summary);
  return summary;
}

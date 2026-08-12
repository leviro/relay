import { INTERACTIVE_TYPES } from "./interactive.js";

/**
 * What Compose sends, and whether it is allowed to send yet.
 *
 * Both were inline in the page, and both are pure functions of the form — no
 * DOM, no state setters, nothing React. Pulling them out is not tidying: these
 * are the two places in Compose where a mistake is completely silent. A field
 * that stops being appended does not error, the message simply goes somewhere
 * else or without its schedule; and a validation rule that stops firing does
 * not error either, it enables a button that produces a 400 the operator
 * cannot act on.
 *
 * Out here they can be checked directly, over every combination, instead of
 * only through whatever a component test happens to click.
 */

/** Recipient modes whose target is chosen from a directory list. */
const PICKED_TARGET_TYPES = [
  "contact",
  "group",
  "channel",
  "local_contact",
  "contact_group",
  "label",
];

/**
 * Is there a WhatsApp recipient?
 *
 * @param {object} form
 * @returns {boolean}
 */
function hasWhatsAppTarget(form) {
  const { targetType, target, customNumber, isPhoneValid, customJid } = form;
  if (PICKED_TARGET_TYPES.includes(targetType)) return Boolean(target);
  if (targetType === "custom") return Boolean(customNumber) && isPhoneValid;
  if (targetType === "jid") return Boolean(customJid);
  // A status goes to the contact list, so there is nothing to pick.
  if (targetType === "status") return true;
  return false;
}

/**
 * Whether the compose form is complete enough to send.
 *
 * @param {object} form
 * @param {boolean} form.wantsWhatsAppTarget
 * @param {boolean} form.wantsTelegram
 * @param {string} form.telegramChatId
 * @param {string} form.targetType
 * @param {string} form.target
 * @param {string} form.customNumber
 * @param {boolean} form.isPhoneValid
 * @param {string} form.customJid
 * @param {string} form.messageType
 * @param {string} form.text
 * @param {number} form.attachmentCount gallery picks included
 * @param {boolean} form.interactiveReady
 * @param {boolean} form.isScheduled
 * @param {string} form.scheduleAt
 * @returns {boolean}
 */
export function canSendCompose(form) {
  if (form.wantsWhatsAppTarget && !hasWhatsAppTarget(form)) return false;
  if (form.wantsTelegram && !form.telegramChatId) return false;

  if (INTERACTIVE_TYPES.includes(form.messageType)) {
    if (!form.interactiveReady) return false;
  } else if (form.messageType === "text") {
    if (!form.text) return false;
  } else if (form.attachmentCount === 0) {
    return false;
  }

  // Scheduling with no time is the one that has to be caught here: the button
  // would otherwise say "Schedule" and send immediately.
  if (form.isScheduled && !form.scheduleAt) return false;
  return true;
}

/**
 * The JID (or pseudo-JID) a send is addressed to, given the chosen mode.
 *
 * `custom` uses the number the phone widget resolved rather than the digits in
 * the field: the widget turns them into E.164 with a country code, and the raw
 * value addresses whatever those digits mean without one.
 *
 * @param {object} form
 * @param {() => string} resolvePhoneNumber
 * @returns {string}
 */
export function composeTarget(form, resolvePhoneNumber) {
  if (form.targetType === "custom") return resolvePhoneNumber();
  if (form.targetType === "jid") return form.customJid;
  if (form.targetType === "status") return "status@broadcast";
  return form.target;
}

/**
 * The multipart body for `POST /compose`.
 *
 * @param {object} form the same shape `canSendCompose` takes, plus content
 * @param {() => string} resolvePhoneNumber
 * @returns {FormData}
 */
export function buildComposeFormData(form, resolvePhoneNumber) {
  const body = new FormData();
  body.append("sendPlatforms", form.sendPlatforms);

  if (form.wantsTelegram) {
    body.append("telegramChatId", form.telegramChatId);
    body.append("telegramIdentity", form.telegramIdentity);
  }

  if (form.wantsWhatsAppTarget) {
    body.append("targetType", form.targetType);
    body.append("target", composeTarget(form, resolvePhoneNumber));
  }

  body.append("messageType", form.messageType);
  if (INTERACTIVE_TYPES.includes(form.messageType)) {
    body.append("interactive", JSON.stringify(form.interactive));
  }
  body.append("text", form.text);
  body.append("caption", form.caption);
  body.append("ptt", form.ptt);

  for (const attachment of form.mediaFiles) {
    body.append("media", attachment.file);
  }

  if (form.galleryPicks.length > 0) {
    body.append(
      "galleryItemIds",
      JSON.stringify(form.galleryPicks.map((item) => item.id)),
    );
  }
  // Only uploads can be saved: a gallery pick is already there, and asking the
  // server to save it again would duplicate the row against the quota.
  if (form.saveToGallery && form.mediaFiles.length > 0) {
    body.append("saveToGallery", "true");
  }

  if (form.isScheduled && form.scheduleAt) {
    body.append("scheduleAt", new Date(form.scheduleAt).toISOString());
    if (form.recurrence) body.append("recurrence", form.recurrence);
  }

  return body;
}

export default { canSendCompose, composeTarget, buildComposeFormData };

export const EMPTY_CAMPAIGN_FORM = {
  name: "",
  text: "",
  platform: "whatsapp",
  telegramIdentity: "",
  delayMinSeconds: 3,
  delayMaxSeconds: 8,
  scheduledStartTime: "",
  recipients: [],
  // Set only when the message came from a template. `templateVersion` is the
  // exact snapshot the campaign is pinned to — the server sends that version's
  // content, not whatever the template says by the time the queue runs.
  templateId: "",
  templateVersion: "",
};

/**
 * Which required field is missing, or `null` when the campaign is complete.
 *
 * A name, because the list is how a campaign is found again; a message,
 * because an empty one is a send to thousands of people with nothing in it;
 * recipients, because a campaign with none queues silently to nobody; and a
 * Telegram identity, because the bot and the personal account are different
 * senders with different chats and the server cannot guess which was meant.
 *
 * Returned as a key rather than a sentence so the caller translates it, and so
 * this stays a pure function of the form — the part worth testing exhaustively,
 * since every combination is a way for a campaign to go out wrong.
 *
 * @param {typeof EMPTY_CAMPAIGN_FORM} form
 * @returns {"name"|"message"|"recipients"|"identity"|null}
 */
export function missingCampaignField(form) {
  if (!form.name?.trim()) return "name";
  if (!form.text?.trim()) return "message";
  if (!form.recipients?.length) return "recipients";
  if (form.platform === "telegram" && !form.telegramIdentity) return "identity";
  return null;
}

/** The locale key naming what is missing. */
export const MISSING_FIELD_MESSAGE = {
  name: "campaign.nameRequired",
  message: "campaign.messageRequired",
  recipients: "campaign.recipientRequired",
  identity: "campaign.identityRequired",
};

/**
 * The create request's body.
 *
 * `recipientJids` is a JSON **string** beside the array, and it is the one the
 * server reads — the array travels only because the rest of the form does. A
 * campaign whose string is empty queues to nobody while the dialog looked
 * complete, which is why this is one function rather than an object literal at
 * the call site.
 *
 * @param {typeof EMPTY_CAMPAIGN_FORM} form
 */
export function campaignPayload(form) {
  return {
    ...form,
    messageType: "text",
    recipientJids: JSON.stringify(form.recipients),
  };
}

export default {
  EMPTY_CAMPAIGN_FORM,
  missingCampaignField,
  MISSING_FIELD_MESSAGE,
  campaignPayload,
};

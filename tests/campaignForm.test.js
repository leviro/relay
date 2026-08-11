import {
  campaignPayload,
  EMPTY_CAMPAIGN_FORM,
  MISSING_FIELD_MESSAGE,
  missingCampaignField,
} from "../client/src/lib/campaignForm.js";

/**
 * What stops a campaign going out wrong, checked directly.
 *
 * A component test reaches the combinations it can click through; these are
 * pure, so every combination is reachable. That matters more here than
 * anywhere else in the client: a campaign is one click that sends to thousands
 * of people, and there is no recall for the ones already delivered.
 */

const complete = {
  ...EMPTY_CAMPAIGN_FORM,
  name: "Autumn promo",
  text: "Hello everyone",
  recipients: [{ jid: "1@s.whatsapp.net", name: "Sara" }],
};

const form = (overrides) => ({ ...complete, ...overrides });

describe("what a campaign needs before it can be created", () => {
  test("a name, a message and at least one recipient are enough", () => {
    expect(missingCampaignField(complete)).toBeNull();
  });

  test.each([
    ["name", { name: "" }],
    ["message", { text: "" }],
    ["recipients", { recipients: [] }],
  ])("a missing %s is named", (expected, overrides) => {
    expect(missingCampaignField(form(overrides))).toBe(expected);
  });

  test("whitespace is not a name, and is not a message", () => {
    // `"   "` is truthy. Without the trim a campaign called nothing at all
    // goes out, and the operator cannot find it in the list afterwards.
    expect(missingCampaignField(form({ name: "   " }))).toBe("name");
    expect(missingCampaignField(form({ text: "\n\t " }))).toBe("message");
  });

  test("a Telegram campaign also needs an identity; a WhatsApp one does not", () => {
    // The bot and the personal account are different senders with different
    // chats, and the server cannot guess which was meant.
    expect(missingCampaignField(form({ platform: "telegram" }))).toBe(
      "identity",
    );
    expect(
      missingCampaignField(
        form({ platform: "telegram", telegramIdentity: "bot" }),
      ),
    ).toBeNull();
    expect(missingCampaignField(form({ telegramIdentity: "" }))).toBeNull();
  });

  test("the first missing field is the one reported", () => {
    // Not a list: the dialog shows one message, and naming the last omission
    // of four sends the operator to the wrong field.
    expect(missingCampaignField(EMPTY_CAMPAIGN_FORM)).toBe("name");
  });

  test("every verdict has a message to show for it", () => {
    for (const field of ["name", "message", "recipients", "identity"]) {
      expect(MISSING_FIELD_MESSAGE[field]).toMatch(/^campaign\./);
    }
  });
});

describe("what the create request carries", () => {
  test("the recipients travel as a JSON string, which is the field the server reads", () => {
    const body = campaignPayload(complete);
    expect(JSON.parse(body.recipientJids)).toEqual(complete.recipients);
  });

  test("an empty selection serialises to an empty array, not to undefined", () => {
    // A campaign whose string is missing queues to nobody while reporting
    // success — the failure mode this function exists to make impossible.
    expect(campaignPayload(form({ recipients: [] })).recipientJids).toBe("[]");
  });

  test("the form's own fields are carried through", () => {
    const body = campaignPayload(
      form({
        delayMinSeconds: 10,
        delayMaxSeconds: 20,
        scheduledStartTime: "2026-09-01T10:30",
        templateId: "t1",
        templateVersion: "3",
      }),
    );
    expect(body).toMatchObject({
      name: "Autumn promo",
      text: "Hello everyone",
      platform: "whatsapp",
      delayMinSeconds: 10,
      delayMaxSeconds: 20,
      scheduledStartTime: "2026-09-01T10:30",
      templateId: "t1",
      templateVersion: "3",
      messageType: "text",
    });
  });
});

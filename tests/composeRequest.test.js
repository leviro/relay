import {
  buildComposeFormData,
  canSendCompose,
  composeTarget,
} from "../client/src/lib/composeRequest.js";

/**
 * The two silent halves of Compose, checked directly.
 *
 * A component test can only reach the combinations it clicks through. These
 * are pure, so every combination is reachable — which matters because both
 * fail without an error: a missing body field sends the message somewhere else
 * or without its schedule, and a validation rule that stops firing enables a
 * button that produces a 400 the operator cannot act on.
 */

/** A complete, valid single-contact text send. */
const base = {
  sendPlatforms: "whatsapp",
  wantsWhatsAppTarget: true,
  wantsTelegram: false,
  telegramChatId: "",
  telegramIdentity: "bot",
  targetType: "contact",
  target: "201000000001@s.whatsapp.net",
  customNumber: "",
  isPhoneValid: true,
  customJid: "",
  messageType: "text",
  text: "hello",
  caption: "",
  ptt: false,
  interactive: null,
  interactiveReady: false,
  attachmentCount: 0,
  mediaFiles: [],
  galleryPicks: [],
  saveToGallery: false,
  isScheduled: false,
  scheduleAt: "",
  recurrence: "",
};

const form = (overrides) => ({ ...base, ...overrides });
const read = (body) => Object.fromEntries(body.entries());

describe("when a send is allowed", () => {
  test("a contact with text is enough", () => {
    expect(canSendCompose(base)).toBe(true);
  });

  test.each([
    ["no text", { text: "" }],
    ["no picked target", { target: "" }],
    ["a scheduled send with no time", { isScheduled: true, scheduleAt: "" }],
  ])("%s is refused", (_label, overrides) => {
    expect(canSendCompose(form(overrides))).toBe(false);
  });

  test("a status needs no target of its own", () => {
    expect(canSendCompose(form({ targetType: "status", target: "" }))).toBe(
      true,
    );
  });

  test("a manual number must be valid, not merely present", () => {
    // The widget's own verdict. Without it the send goes to a JID built from
    // digits that are not a phone number, and WhatsApp answers "not on
    // WhatsApp" for a contact the operator can see in their phone.
    const manual = { targetType: "custom", target: "", customNumber: "+2010" };
    expect(canSendCompose(form({ ...manual, isPhoneValid: true }))).toBe(true);
    expect(canSendCompose(form({ ...manual, isPhoneValid: false }))).toBe(
      false,
    );
  });

  test("a media message needs an attachment, from either source", () => {
    const media = { messageType: "image", text: "" };
    expect(canSendCompose(form({ ...media, attachmentCount: 0 }))).toBe(false);
    // A gallery pick counts: the send copies it into uploads, so as far as the
    // recipient is concerned it is the same attachment.
    expect(canSendCompose(form({ ...media, attachmentCount: 1 }))).toBe(true);
  });

  test("an interactive message is judged on its own completeness, not on text", () => {
    // A poll carries neither text nor an attachment — its content is in
    // `interactive` — so gating it on those left every poll permanently
    // incomplete however many fields were filled in.
    const poll = { messageType: "poll", text: "", attachmentCount: 0 };
    expect(canSendCompose(form({ ...poll, interactiveReady: false }))).toBe(
      false,
    );
    expect(canSendCompose(form({ ...poll, interactiveReady: true }))).toBe(
      true,
    );
  });

  test("a Telegram send needs a chat, whatever WhatsApp has", () => {
    const both = { wantsTelegram: true, sendPlatforms: "both" };
    expect(canSendCompose(form({ ...both, telegramChatId: "" }))).toBe(false);
    expect(canSendCompose(form({ ...both, telegramChatId: "-100" }))).toBe(
      true,
    );
  });
});

describe("what the request carries", () => {
  const resolvePhone = () => "+201000000009";

  test("a plain text send", () => {
    const body = read(buildComposeFormData(base, resolvePhone));
    expect(body).toMatchObject({
      sendPlatforms: "whatsapp",
      targetType: "contact",
      target: "201000000001@s.whatsapp.net",
      messageType: "text",
      text: "hello",
    });
    expect(body.scheduleAt).toBeUndefined();
    expect(body.media).toBeUndefined();
  });

  test.each([
    ["contact", "201000000001@s.whatsapp.net"],
    ["status", "status@broadcast"],
    ["jid", "999@s.whatsapp.net"],
  ])("a %s target resolves to %s", (targetType, expected) => {
    const shape = form({ targetType, customJid: "999@s.whatsapp.net" });
    expect(composeTarget(shape, resolvePhone)).toBe(expected);
  });

  test("a manual number is the widget's E.164, not the raw field", () => {
    const shape = form({ targetType: "custom", customNumber: "1000000009" });
    expect(composeTarget(shape, resolvePhone)).toBe("+201000000009");
  });

  test("a scheduled send carries an ISO instant, and a recurrence when set", () => {
    const body = read(
      buildComposeFormData(
        form({
          isScheduled: true,
          scheduleAt: "2026-09-01T10:30",
          recurrence: "0 9 * * 1",
        }),
        resolvePhone,
      ),
    );
    expect(body.scheduleAt).toBe(new Date("2026-09-01T10:30").toISOString());
    expect(body.recurrence).toBe("0 9 * * 1");
  });

  test("an unscheduled send carries neither, even with a stale time in state", () => {
    // Turning scheduling off leaves `scheduleAt` behind; sending it anyway
    // would queue an immediate message for a time in the past.
    const body = read(
      buildComposeFormData(
        form({ isScheduled: false, scheduleAt: "2026-09-01T10:30" }),
        resolvePhone,
      ),
    );
    expect(body.scheduleAt).toBeUndefined();
  });

  test("every attachment is appended under the same name", () => {
    const files = [
      { file: new File(["a"], "one.png", { type: "image/png" }) },
      { file: new File(["b"], "two.png", { type: "image/png" }) },
    ];
    const body = buildComposeFormData(
      form({ messageType: "album", mediaFiles: files }),
      resolvePhone,
    );
    expect(body.getAll("media").map((f) => f.name)).toEqual([
      "one.png",
      "two.png",
    ]);
  });

  test("gallery picks travel as ids, not as files", () => {
    const body = read(
      buildComposeFormData(
        form({ galleryPicks: [{ id: "g1" }, { id: "g2" }] }),
        resolvePhone,
      ),
    );
    expect(JSON.parse(body.galleryItemIds)).toEqual(["g1", "g2"]);
  });

  test("save-to-gallery applies to uploads only", () => {
    // A gallery pick is already there; asking the server to save it again
    // duplicates the row against the operator's quota.
    const pickOnly = read(
      buildComposeFormData(
        form({ saveToGallery: true, galleryPicks: [{ id: "g1" }] }),
        resolvePhone,
      ),
    );
    expect(pickOnly.saveToGallery).toBeUndefined();

    const uploaded = read(
      buildComposeFormData(
        form({
          saveToGallery: true,
          mediaFiles: [{ file: new File(["a"], "one.png") }],
        }),
        resolvePhone,
      ),
    );
    expect(uploaded.saveToGallery).toBe("true");
  });

  test("an interactive payload is serialised, and only for interactive types", () => {
    const poll = { name: "Lunch?", options: ["Yes", "No"] };
    const asPoll = read(
      buildComposeFormData(
        form({ messageType: "poll", interactive: poll }),
        resolvePhone,
      ),
    );
    expect(JSON.parse(asPoll.interactive)).toEqual(poll);

    const asText = read(
      buildComposeFormData(form({ interactive: poll }), resolvePhone),
    );
    expect(asText.interactive).toBeUndefined();
  });

  test("a Telegram-only send carries no WhatsApp target", () => {
    const body = read(
      buildComposeFormData(
        form({
          sendPlatforms: "telegram",
          wantsWhatsAppTarget: false,
          wantsTelegram: true,
          telegramChatId: "-100200",
        }),
        resolvePhone,
      ),
    );
    expect(body.telegramChatId).toBe("-100200");
    expect(body.telegramIdentity).toBe("bot");
    expect(body.target).toBeUndefined();
    expect(body.targetType).toBeUndefined();
  });
});

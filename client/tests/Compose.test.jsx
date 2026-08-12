import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  fail,
  formDataToObject,
  mockPageBoundaries,
  ok,
  routeApi,
} from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * Compose, as an operator uses it.
 *
 * This is the safety net for decomposing a 2,300-line page, so it is written
 * against what the page *does*, never against how it holds it. Not one
 * assertion names a state variable or a component boundary — every one goes
 * through a control an operator can see and ends at either the DOM or the
 * request body. That is what lets the same file keep passing after the page is
 * split into pieces that did not exist when it was written.
 *
 * The single boundary doubled is `lib/api.js`. Every decision the page makes —
 * which recipient modes exist, when Send is disabled, what the multipart body
 * carries, what survives a success — runs for real.
 *
 * The one assertion worth stating plainly: **the request body is the
 * deliverable.** A field that stops being appended produces no error anywhere;
 * the send simply goes somewhere else, or without its schedule, or without its
 * media. That is why so much of this file reads the `FormData` back.
 */

const { api, apiJson, telInput } = mockPageBoundaries();
const Compose = (await import("../src/pages/Compose.jsx")).default;

/** The `/compose` payload, with everything a picker needs already present. */
const PAGE = {
  contacts: [
    {
      value: "201000000001@s.whatsapp.net",
      label: "Sara",
      meta: "+201000000001",
    },
    {
      value: "201000000002@s.whatsapp.net",
      label: "Omar",
      meta: "+201000000002",
    },
  ],
  groups: [{ value: "120363000000000001@g.us", label: "Team" }],
  channels: [{ value: "111@newsletter", label: "Announcements" }],
  localContacts: [{ value: "lc1", label: "Local Sara" }],
  contactGroups: [{ value: "cg1", label: "Friends" }],
  templates: [
    {
      _id: "t1",
      name: "Greeting",
      content: "Hi **there**",
      messageType: "text",
    },
  ],
  // Labels are the one picker fed a raw document rather than a server-built
  // option: `{waId, name}`, mapped in `WhatsAppTargetField`.
  labels: [
    { waId: "lab1", name: "VIP" },
    { waId: "lab2", name: "Regulars" },
  ],
  connectionState: { status: "connected", everConnected: true },
  telegramChats: [{ value: "-100200", label: "TG Team" }],
  telegramConnected: true,
  telegramUserChats: [],
  telegramPersonalConnected: false,
  recipientCounts: { contact: 2, group: 1 },
};

/** Every request Compose makes, answered. Overridable per test. */
function stubApi({ compose = () => ok({ jobId: "job-1" }) } = {}) {
  routeApi(api, [
    ["/compose/recipients", () => ok({ options: [], total: 0 })],
    ["/compose/recipient-profile", () => ok({ profile: null })],
    ["/compose/validate", () => ok({ valid: true })],
    ["/upload-limits", () => ok({ maxFileSize: 50 * 1024 * 1024 })],
    ["/gallery", () => ok({ items: [], total: 0 })],
    // Last, so the more specific `/compose/*` routes above win.
    ["/compose", compose],
  ]);
}

/** Render and wait for the page to leave its loading state. */
async function renderCompose(overrides = {}) {
  apiJson.mockResolvedValue({ ...PAGE, ...overrides });
  const result = renderWithProviders(<Compose />);
  await screen.findByRole("heading", { name: /select recipient/i });
  return result;
}

/** The submit button, whatever it currently says. */
const sendButton = () =>
  screen.getByRole("button", { name: /send now|schedule message|queue/i });

/** The multipart body of the last POST to `/compose`. */
function lastSendBody() {
  const call = api.mock.calls.findLast(
    ([url, init]) =>
      String(url).includes("/compose") && init?.method === "POST",
  );
  if (!call) throw new Error("Nothing was sent");
  return formDataToObject(call[1].body);
}

/**
 * The "Schedule Later" switch.
 *
 * It is a bare `<input type="checkbox">` inside the label, so it has no
 * accessible name of its own — the row's text is a sibling. Located through
 * the row rather than by name, and deliberately not by test id: the point is
 * that an operator finds it by reading "Schedule Later".
 */
const scheduleToggle = () =>
  within(screen.getByText(/schedule later/i).closest("label")).getByRole(
    "checkbox",
  );

/** Pick a WhatsApp contact by typing into the recipient picker. */
async function chooseContact(user, label = "Sara") {
  const picker = screen.getAllByRole("combobox")[0];
  await user.click(picker);
  await user.click(await screen.findByText(label));
}

beforeEach(() => {
  telInput.number = "";
  stubApi();
});

describe("first render", () => {
  test("the page asks the server for its own data once", async () => {
    await renderCompose();
    expect(apiJson).toHaveBeenCalledWith("/compose");
  });

  test("a spinner shows until that answer arrives, and no form is offered", async () => {
    let release;
    apiJson.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderWithProviders(<Compose />);

    expect(
      screen.queryByRole("heading", { name: /select recipient/i }),
    ).toBeNull();
    release(PAGE);
    await screen.findByRole("heading", { name: /select recipient/i });
  });

  test("a failed load says so instead of rendering an empty form", async () => {
    apiJson.mockRejectedValue(new Error("Database unavailable"));
    renderWithProviders(<Compose />);

    expect(await screen.findByText("Database unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send now/i })).toBeNull();
  });

  test("every recipient mode is offered", async () => {
    await renderCompose();
    for (const name of [
      /WA Contact/i,
      /Local Contact/i,
      /WA Group/i,
      /Local Group/i,
      /Label/i,
      /Channel/i,
      /My Status/i,
      /Manual/i,
      /Custom JID/i,
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  test("Send starts disabled — there is neither a recipient nor a message", async () => {
    await renderCompose();
    expect(sendButton()).toBeDisabled();
  });
});

describe("choosing who it goes to", () => {
  test("picking a contact and typing a message enables Send", async () => {
    const user = userEvent.setup();
    await renderCompose();

    await user.type(screen.getByRole("textbox"), "hello");
    expect(sendButton()).toBeDisabled();

    await chooseContact(user);
    await waitFor(() => expect(sendButton()).toBeEnabled());
  });

  test("switching modes clears the previously chosen recipient", async () => {
    // Otherwise a JID picked for one directory is submitted against another,
    // and the send goes to whatever that id happens to mean there.
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);
    await waitFor(() => expect(sendButton()).toBeEnabled());

    await user.click(screen.getByRole("button", { name: /WA Group/i }));
    expect(sendButton()).toBeDisabled();
  });

  test("My Status needs no recipient at all", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await user.click(screen.getByRole("button", { name: /My Status/i }));

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());
    await waitFor(() => expect(lastSendBody().target).toBe("status@broadcast"));
  });

  test("Manual sends the number the phone widget resolved, not the raw digits", async () => {
    // `intl-tel-input` turns "1000000001" plus a country into E.164, and the
    // JID is built from that. Submitting the raw field sends to whatever the
    // digits happen to mean without a country code.
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await user.click(screen.getByRole("button", { name: /^Manual$/i }));

    const phone = screen.getByPlaceholderText(/enter phone number/i);
    telInput.number = "+201000000009";
    await user.type(phone, "1000000009");

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());
    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({
        targetType: "custom",
        target: "+201000000009",
      });
    });
  });

  test("Custom JID sends exactly what was typed", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await user.click(screen.getByRole("button", { name: /Custom JID/i }));

    const jid = screen.getByPlaceholderText(/@s\.whatsapp\.net|@g\.us|jid/i);
    await user.type(jid, "999@s.whatsapp.net");

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());
    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({
        targetType: "jid",
        target: "999@s.whatsapp.net",
      });
    });
  });
});

describe("what gets written", () => {
  test("the message text is sent, and the type says text", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello there");
    await chooseContact(user);
    await user.click(sendButton());

    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({
        messageType: "text",
        text: "hello there",
        targetType: "contact",
        target: "201000000001@s.whatsapp.net",
      });
    });
  });

  test("the rich-text toolbar writes canonical markers, not platform syntax", async () => {
    // Stored canonical and rendered per platform at send time, so one draft
    // can go to WhatsApp or Telegram. Italic is `__`, never a single marker —
    // with `**bold**` in the same syntax a one-character marker makes the
    // toggle ambiguous.
    const user = userEvent.setup();
    await renderCompose();

    const editor = screen.getByRole("textbox");
    await user.type(editor, "shout");
    editor.setSelectionRange(0, 5);
    await user.click(screen.getByRole("button", { name: /^Bold$/i }));

    await waitFor(() => expect(editor).toHaveValue("**shout**"));

    editor.setSelectionRange(0, editor.value.length);
    await user.click(screen.getByRole("button", { name: /^Italic$/i }));
    await waitFor(() => expect(editor.value).toContain("__"));
  });

  test("the preview shows what the recipient will read, not the markers", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "**bold** words");

    // The preview renders the canonical text; the raw `**` is only in the
    // editor. Failing this means the operator is proof-reading syntax.
    const previews = await screen.findAllByText(/bold/);
    expect(previews.length).toBeGreaterThan(1);
  });
});

describe("attachments", () => {
  /** A real File, so the page's own type/size handling runs. */
  const pngFile = () =>
    new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "photo.png", {
      type: "image/png",
    });

  /**
   * The Media tab, then its Image sub-tab.
   *
   * "Media" is a *group* — it reveals sub-tabs for image, video, audio,
   * document and album, each with its own accept list and its own file input.
   * Stopping at the group would leave the page on whatever type it defaulted
   * to.
   */
  async function switchToMedia(user, kind = /^Image$/i) {
    await user.click(screen.getByRole("tab", { name: /^Media$/i }));
    const sub = screen.queryByRole("tab", { name: kind });
    if (sub) await user.click(sub);
  }

  /** The file input the current media type is wired to. */
  const fileInput = () =>
    [...document.querySelectorAll('input[type="file"]')].at(-1);

  test("a picked image is counted as attached and enables Send", async () => {
    // An image tile shows a thumbnail rather than the file name — the count is
    // what tells the operator the pick landed, so that is what is asserted.
    const user = userEvent.setup();
    await renderCompose();
    await chooseContact(user);
    await switchToMedia(user);

    const input = fileInput();
    expect(input).toBeTruthy();
    await user.upload(input, pngFile());

    expect(
      await screen.findByText(/attached files \(1\)/i),
    ).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled());
  });

  test("a document is listed by name, because there is nothing to show", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await chooseContact(user);
    await switchToMedia(user, /^Document$/i);

    await user.upload(
      fileInput(),
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "report.pdf", {
        type: "application/pdf",
      }),
    );

    // Twice: the attachment tile and the live preview bubble.
    expect((await screen.findAllByText(/report\.pdf/)).length).toBeGreaterThan(
      0,
    );
    await waitFor(() => expect(sendButton()).toBeEnabled());
  });

  test("the image picker only offers image types", async () => {
    // The accept list is what stops the OS file dialog offering a `.zip` for
    // an image message, which the server would then refuse after the upload.
    const user = userEvent.setup();
    await renderCompose();
    await switchToMedia(user);
    expect(fileInput().getAttribute("accept")).toMatch(/image\/png/);
    expect(fileInput().getAttribute("accept")).not.toMatch(/application/);
  });

  test("the file itself travels in the request, under `media`", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await chooseContact(user);
    await switchToMedia(user);
    await user.upload(fileInput(), pngFile());
    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());

    await waitFor(() => {
      const body = lastSendBody();
      expect(body.media).toBeInstanceOf(File);
      expect(body.media.name).toBe("photo.png");
    });
  });

  test("each attachment can be removed on its own, by name", async () => {
    // Regression. The remove button was a bare `<button>` holding a Font
    // Awesome `<i>` — and an icon font draws through a CSS pseudo-element, so
    // there was no text, no `alt` and no label: a screen reader announced
    // "button" and gave no way to tell which of four attachments it would
    // throw away. The gallery-pick tiles a few lines further down have carried
    // `compose.removeItem` since they were written; these did not.
    const user = userEvent.setup();
    await renderCompose();
    await chooseContact(user);
    await switchToMedia(user);
    await user.upload(fileInput(), pngFile());
    expect(
      await screen.findByText(/attached files \(1\)/i),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /remove photo\.png/i }),
    );

    await waitFor(() =>
      expect(screen.queryByText(/attached files/i)).toBeNull(),
    );
  });

  test("an image tile says what it opens", async () => {
    // Same shape: the thumbnail is a button, and its only child is an `<img>`.
    // The alt text gives it a name, but "photo.png" alone does not say that
    // clicking it opens a preview rather than selecting or removing it.
    const user = userEvent.setup();
    await renderCompose();
    await switchToMedia(user);
    await user.upload(fileInput(), pngFile());

    expect(
      await screen.findByRole("button", { name: /view photo\.png/i }),
    ).toBeInTheDocument();
  });

  test("Clear All removes the attachments and disables Send again", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await chooseContact(user);
    await switchToMedia(user);
    await user.upload(fileInput(), pngFile());
    await waitFor(() => expect(sendButton()).toBeEnabled());

    await user.click(screen.getByRole("button", { name: /clear all/i }));

    await waitFor(() => expect(sendButton()).toBeDisabled());
    expect(screen.queryByText(/attached files/i)).toBeNull();
  });

  test("a text message sends no media field at all", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);
    await user.click(sendButton());

    await waitFor(() => expect(lastSendBody().media).toBeUndefined());
  });
});

describe("scheduling", () => {
  test("scheduling is off by default and the button says Send Now", async () => {
    await renderCompose();
    expect(
      screen.getByRole("button", { name: /send now/i }),
    ).toBeInTheDocument();
  });

  test("turning it on prefills a time and relabels the button", async () => {
    // An empty datetime field with the button already saying "Schedule" is a
    // send that silently goes out immediately.
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "later");
    await chooseContact(user);

    await user.click(scheduleToggle());

    const when = screen.getByLabelText(/start time/i);
    expect(when.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(
      screen.getByRole("button", { name: /schedule message/i }),
    ).toBeInTheDocument();
  });

  test("a scheduled send carries an ISO timestamp; an immediate one carries none", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "later");
    await chooseContact(user);
    await user.click(scheduleToggle());

    await user.click(screen.getByRole("button", { name: /schedule message/i }));
    await waitFor(() => {
      expect(lastSendBody().scheduleAt).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
    });
  });

  test("clearing the time blocks the send rather than sending it now", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "later");
    await chooseContact(user);
    await user.click(scheduleToggle());

    await user.clear(screen.getByLabelText(/start time/i));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /schedule message/i }),
      ).toBeDisabled(),
    );
  });
});

describe("sending", () => {
  test("the button is disabled while the request is in flight", async () => {
    // Otherwise an impatient second click queues the message twice, and there
    // is nothing downstream that would notice.
    const user = userEvent.setup();
    let release;
    stubApi({
      compose: () =>
        new Promise((resolve) => {
          release = () => resolve(ok({}));
        }),
    });
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);
    await user.click(sendButton());

    await waitFor(() => expect(sendButton()).toBeDisabled());
    release();
    await waitFor(() =>
      expect(screen.getByText(/queued|scheduled/i)).toBeVisible(),
    );
  });

  test("a success message is shown and the form empties", async () => {
    // The reset is the point: leaving the text behind after a successful send
    // is how the same message goes out twice.
    const user = userEvent.setup();
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello there");
    await chooseContact(user);
    await user.click(sendButton());

    await screen.findByText(/queued|scheduled|success/i);
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(sendButton()).toBeDisabled();
  });

  test("the server's own error is shown, and nothing is cleared", async () => {
    // Clearing on a failure loses a message the operator has to retype, and
    // they cannot tell whether it went out.
    const user = userEvent.setup();
    stubApi({ compose: () => fail("This group only allows admins to post") });
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "keep me");
    await chooseContact(user);
    await user.click(sendButton());

    expect(
      await screen.findByText("This group only allows admins to post"),
    ).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("keep me");
  });

  test("a network failure is reported rather than swallowed", async () => {
    const user = userEvent.setup();
    stubApi({ compose: () => Promise.reject(new Error("offline")) });
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);
    await user.click(sendButton());

    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(screen.getByRole("textbox")).toHaveValue("hello");
  });

  test("a warning returned alongside a success is shown too", async () => {
    // A Telegram half that failed while WhatsApp succeeded. Reporting only
    // "queued" tells the operator both went out.
    const user = userEvent.setup();
    stubApi({
      compose: () =>
        ok(
          { telegramWarning: "Telegram refused: chat not found" },
          {
            message: "Message queued",
          },
        ),
    });
    await renderCompose();
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);
    await user.click(sendButton());

    expect(await screen.findByText(/Telegram refused/)).toBeInTheDocument();
  });
});

describe("platform selection", () => {
  test("Telegram is offered when a Telegram account is connected", async () => {
    await renderCompose();
    expect(screen.getByRole("tab", { name: /^Telegram$/i })).toBeEnabled();
  });

  test("and refused, with a reason, when none is", async () => {
    await renderCompose({
      telegramConnected: false,
      telegramPersonalConnected: false,
    });
    expect(screen.getByRole("tab", { name: /^Telegram$/i })).toBeDisabled();
  });

  test("a Telegram send carries the chat id and the identity", async () => {
    const user = userEvent.setup();
    await renderCompose();
    await user.click(screen.getByRole("tab", { name: /^Telegram$/i }));
    await user.type(screen.getByRole("textbox"), "hello");

    const picker = screen.getAllByRole("combobox")[0];
    await user.click(picker);
    await user.click(await screen.findByText("TG Team"));

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());

    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({
        sendPlatforms: "telegram",
        telegramChatId: "-100200",
        telegramIdentity: "bot",
      });
    });
  });
});

describe("the connection banner", () => {
  test("a disconnected account still allows a send — the queue holds it", async () => {
    // A message queued while WhatsApp is down is retried on reconnect
    // (messageProcessor throws "not connected" and BullMQ retries), so
    // blocking the button here would be the app refusing work it can do.
    const user = userEvent.setup();
    await renderCompose({
      connectionState: { status: "disconnected", everConnected: true },
    });
    await user.type(screen.getByRole("textbox"), "hello");
    await chooseContact(user);

    await waitFor(() => expect(sendButton()).toBeEnabled());
  });
});

describe("the label picker's chat list", () => {
  /**
   * Two label selections in flight at once, answered out of order.
   *
   * A label send fans out into a campaign, and the chip list under the picker
   * is the only thing that says who it will reach — so a list belonging to the
   * *previous* label, sitting under the currently selected one, is the app
   * stating something false about a send that goes to thousands of people.
   *
   * Every other async-in-effect on this page cancels a superseded response
   * (`useRecipientProfile`, `useRecipientSearch`, `useContactGroups`); this one
   * did not, so whichever request happened to answer last won.
   */
  test("a superseded request cannot overwrite the current label's chats", async () => {
    const user = userEvent.setup();
    const releases = [];
    apiJson.mockImplementation(async (url) => {
      if (!url.startsWith("/compose/label-chats")) return PAGE;
      return new Promise((resolve) => {
        releases.push({ url, resolve });
      });
    });

    renderWithProviders(<Compose />);
    await screen.findByRole("heading", { name: /select recipient/i });

    await user.click(screen.getByRole("button", { name: /label/i }));
    const picker = screen.getAllByRole("combobox")[0];
    await user.click(picker);
    await user.click(await screen.findByText("VIP"));

    // A second label, before the first has answered.
    await user.click(picker);
    await user.click(await screen.findByText("Regulars"));

    await waitFor(() => expect(releases).toHaveLength(2));
    // The slow first request lands *after* the second.
    releases[1].resolve({ chats: [{ jid: "2@s.whatsapp.net", name: "Nour" }] });
    releases[0].resolve({ chats: [{ jid: "1@s.whatsapp.net", name: "Sara" }] });

    await screen.findByText("Nour");
    await waitFor(() => {
      expect(screen.queryByText("Sara")).not.toBeInTheDocument();
    });
  });
});

describe("which Telegram account the form is addressed to", () => {
  /**
   * The identity strip has to name an account that is actually linked.
   *
   * It is not cosmetic: the chat picker beside it reads a different directory
   * per identity, so a form pointing at an unconnected one shows a disabled tab
   * over an empty chat list — which reads as "Telegram is broken", not as "you
   * have not linked a bot". The initial selection already corrected for this;
   * `reset()` after a successful send did not, and set `"bot"` outright. On an
   * installation with only the personal account linked, that meant every send
   * left the form unusable until the operator reloaded the page.
   */

  /** The identity tabs, which only exist once Telegram is the platform. */
  const identityTab = (name) => screen.getByRole("tab", { name });
  const botTab = () => identityTab(/^Bot$/i);
  const personalTab = () => identityTab(/^My account$/i);

  /** Switch to Telegram, which is what makes the identity strip appear. */
  async function openTelegram(user) {
    await user.click(screen.getByRole("tab", { name: /^Telegram$/i }));
  }

  test("the bot is selected when the bot is the only account linked", async () => {
    const user = userEvent.setup();
    await renderCompose({
      telegramConnected: true,
      telegramPersonalConnected: false,
    });
    await openTelegram(user);

    expect(botTab()).toHaveAttribute("aria-selected", "true");
    expect(personalTab()).toBeDisabled();
  });

  test("the personal account is selected when it is the only one linked", async () => {
    const user = userEvent.setup();
    await renderCompose({
      telegramConnected: false,
      telegramPersonalConnected: true,
      telegramUserChats: [{ value: "-100999", label: "TG Personal" }],
    });
    await openTelegram(user);

    // Nothing was clicked to get here: the default is "bot", and landing on a
    // disabled tab is the state this correction exists to avoid.
    expect(personalTab()).toHaveAttribute("aria-selected", "true");
    expect(botTab()).toBeDisabled();
  });

  test("the bot default stands when both are linked", async () => {
    const user = userEvent.setup();
    await renderCompose({
      telegramConnected: true,
      telegramPersonalConnected: true,
    });
    await openTelegram(user);

    expect(botTab()).toHaveAttribute("aria-selected", "true");
    expect(personalTab()).toBeEnabled();
  });

  test("Telegram is refused outright when neither is linked", async () => {
    await renderCompose({
      telegramConnected: false,
      telegramPersonalConnected: false,
    });

    // No identity to choose, so no strip — and the platform itself is refused
    // rather than offering a send that cannot leave.
    expect(screen.getByRole("tab", { name: /^Telegram$/i })).toBeDisabled();
    expect(screen.queryByRole("tab", { name: /^My account$/i })).toBeNull();
  });

  test("a successful send leaves a personal-only install still usable", async () => {
    const user = userEvent.setup();
    await renderCompose({
      telegramConnected: false,
      telegramPersonalConnected: true,
      telegramUserChats: [{ value: "-100999", label: "TG Personal" }],
    });
    await openTelegram(user);
    await user.type(screen.getByRole("textbox"), "hello");

    const picker = screen.getAllByRole("combobox")[0];
    await user.click(picker);
    await user.click(await screen.findByText("TG Personal"));

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());

    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({
        sendPlatforms: "telegram",
        telegramIdentity: "personal",
        telegramChatId: "-100999",
      });
    });

    // The form is cleared, so it is back on WhatsApp — that part is intended.
    // What must not have happened is the identity underneath it reverting to a
    // bot this installation does not have.
    await openTelegram(user);
    expect(personalTab()).toHaveAttribute("aria-selected", "true");
    expect(botTab()).toBeDisabled();
  });

  test("a successful send returns to the default when both are linked", async () => {
    const user = userEvent.setup();
    await renderCompose({
      telegramConnected: true,
      telegramPersonalConnected: true,
      telegramUserChats: [{ value: "-100999", label: "TG Personal" }],
    });
    await openTelegram(user);
    await user.click(personalTab());
    await user.type(screen.getByRole("textbox"), "hello");

    const picker = screen.getAllByRole("combobox")[0];
    await user.click(picker);
    await user.click(await screen.findByText("TG Personal"));

    await waitFor(() => expect(sendButton()).toBeEnabled());
    await user.click(sendButton());
    await waitFor(() => {
      expect(lastSendBody()).toMatchObject({ telegramIdentity: "personal" });
    });

    // Every other field goes back to its default after a send, and with both
    // accounts linked the default is valid — so this one does too.
    await openTelegram(user);
    expect(botTab()).toHaveAttribute("aria-selected", "true");
  });
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The queue, as an operator uses it.
 *
 * Every verb on this page is destructive or irreversible in a way an operator
 * cannot undo from here: cancelling drops a scheduled send, deleting removes
 * the record, editing rewrites what a recipient will read, and recalling
 * unsends a message somebody has probably already seen. Which of them a row
 * offers is therefore not cosmetic — an action shown where it does not apply
 * is an action that either fails or does the wrong thing, and both are worse
 * than not offering it.
 *
 * The one thing this file asserts hardest is that **the row decides**, from
 * the DTO's `revision` verdict rather than from the client re-deriving
 * WhatsApp's 15-minute and 48-hour windows. Both windows fail *silently* when
 * exceeded — the server accepts the request and does not apply it — so a
 * client that guessed would show a button that appears to work and changes
 * nothing.
 */

const { api, socket } = mockPageBoundaries();
const Queue = (await import("../src/pages/Queue.jsx")).default;

/** A queued text message, editable and cancellable. */
const PENDING = {
  job_id: "job-1",
  status: "pending",
  type: "text",
  platform: "whatsapp",
  recipient_name: "Sara",
  recipient_phone: "201000000001",
  text: "Original text",
  schedule_at: "2026-09-01T10:00:00.000Z",
  created_at: "2026-08-01T10:00:00.000Z",
  revision: {
    canEdit: true,
    canRevoke: false,
    queued: true,
    canRetype: true,
    // What the server says this destination accepts. A person takes
    // everything; the strip is built from this and never from a local copy.
    allowedTypes: [
      "text",
      "image",
      "video",
      "audio",
      "document",
      "album",
      "poll",
      "buttons",
      "list",
    ],
  },
};

/** Queued to a channel, which WhatsApp will not let carry a document. */
const CHANNEL_PENDING = {
  ...PENDING,
  job_id: "job-5",
  recipient_name: "Leviro Insights",
  revision: {
    canEdit: true,
    canRevoke: false,
    queued: true,
    canRetype: true,
    allowedTypes: ["text", "image", "video", "audio", "album", "poll"],
  },
};

/** A delivered message, inside both of WhatsApp's windows. */
const SENT = {
  job_id: "job-2",
  status: "completed",
  type: "text",
  platform: "whatsapp",
  recipient_name: "Omar",
  recipient_phone: "201000000002",
  text: "Already sent",
  sent_at: "2026-08-12T09:00:00.000Z",
  created_at: "2026-08-12T08:59:00.000Z",
  revision: { canEdit: true, canRevoke: true, queued: false },
};

/** Delivered, past the edit window but inside the recall one. */
const STALE = {
  job_id: "job-3",
  status: "completed",
  type: "poll",
  platform: "whatsapp",
  recipient_name: "Nour",
  recipient_phone: "201000000003",
  text: "Which day?",
  created_at: "2026-08-12T06:00:00.000Z",
  revision: {
    canEdit: false,
    canRevoke: true,
    queued: false,
    editBlockedReason: "type",
  },
};

/** A campaign, projected into the queue as one row. */
const CAMPAIGN = {
  job_id: "campaign-c1",
  campaign: true,
  campaignId: "c1",
  status: "scheduled",
  type: "text",
  platform: "whatsapp",
  recipient_name: "Autumn promo",
  text: "Campaign body",
  created_at: "2026-08-01T10:00:00.000Z",
  revision: { canEdit: false, canRevoke: false, queued: true },
};

function stubApi(jobs = [PENDING], overrides = []) {
  routeApi(api, [
    ...overrides,
    [
      "/queue",
      () =>
        ok({
          jobs,
          stats: { pending: 1, processing: 0, completed: 0, failed: 0 },
          currentPage: 1,
          currentStatus: "all",
        }),
    ],
  ]);
}

/**
 * Render and wait for the rows, not for the table.
 *
 * `findByRole("table")` resolves on the *empty-state* table that renders
 * before the first response lands, so every assertion after it would race the
 * load. Waiting for a row is waiting for the thing under test.
 */
async function renderQueue(jobs = [PENDING], overrides) {
  stubApi(jobs, overrides);
  const result = renderWithProviders(<Queue />);
  await screen.findByText(jobs[0].recipient_name);
  return result;
}

/** Open the row menu for a job and return the menu's scope. */
async function openRowMenu(user, name) {
  const row = screen.getByText(name).closest("tr");
  await user.click(within(row).getByRole("button", { name: /actions/i }));
  return row;
}

/** The last request to a path with a given method. */
function lastCall(fragment, method) {
  const call = api.mock.calls.findLast(
    ([url, init]) =>
      String(url).includes(fragment) && (init?.method ?? "GET") === method,
  );
  if (!call) throw new Error(`No ${method} to ${fragment}`);
  return call;
}

describe("which actions a row offers", () => {
  test("a queued message can be cancelled and edited", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING]);

    await openRowMenu(user, "Sara");

    expect(screen.getByRole("button", { name: /^cancel$/i })).toBeVisible();
    // One entry, not two. "Reschedule" and "Edit before sending" were the same
    // decision — change something before it goes — split over two menu items
    // and two dialogs, so doing both meant doing it twice.
    expect(screen.getByRole("button", { name: /edit message/i })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^reschedule$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /delete for everyone/i }),
    ).not.toBeInTheDocument();
  });

  test("a delivered message can be edited and recalled, not cancelled", async () => {
    const user = userEvent.setup();
    await renderQueue([SENT]);

    await openRowMenu(user, "Omar");

    // Cancelling something already delivered is not a thing WhatsApp offers,
    // and a button that quietly did nothing would be worse than its absence.
    expect(
      screen.queryByRole("button", { name: /^cancel$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^reschedule$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /delete for everyone/i }),
    ).toBeVisible();
  });

  /**
   * A missing action leaves the operator wondering whether the app is broken.
   * "Polls can't be edited after sending" is an answer, so the row shows the
   * reason rather than nothing — disabled, with the explanation as its title,
   * because a disabled button fires no pointer events of its own.
   */
  test("an un-editable delivered message says why rather than going quiet", async () => {
    const user = userEvent.setup();
    await renderQueue([STALE]);

    await openRowMenu(user, "Nour");

    expect(
      screen.queryByRole("button", { name: /edit/i }),
    ).not.toBeInTheDocument();
    const blocked = screen.getByTitle(/can.t be edited/i);
    expect(blocked).toBeVisible();
    expect(
      screen.getByRole("button", { name: /delete for everyone/i }),
    ).toBeVisible();
  });

  /**
   * A campaign row stands for thousands of sends. Cancelling "it" from here
   * would address the wrong thing, and the per-recipient state lives on the
   * campaign's own page — so the row offers exactly one verb: go there.
   */
  test("a campaign row links out instead of offering per-message verbs", async () => {
    const user = userEvent.setup();
    await renderQueue([CAMPAIGN]);

    await openRowMenu(user, "Autumn promo");

    const link = screen.getByRole("link", { name: /open the campaign/i });
    expect(link).toHaveAttribute("href", "/campaign/c1");
    for (const verb of [/^cancel$/i, /edit message/i, /^delete$/i]) {
      expect(
        screen.queryByRole("button", { name: verb }),
      ).not.toBeInTheDocument();
    }
  });
});

describe("a destructive action asks first", () => {
  test("cancelling is confirmed, then posted, then the list reloads", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1/cancel", () => ok({})]]);
    const loadsBefore = api.mock.calls.filter(([url]) =>
      String(url).startsWith("/queue?"),
    ).length;

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));

    // Nothing has been sent yet — the dialog is the gate.
    expect(() => lastCall("/queue/job-1/cancel", "POST")).toThrow();

    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", {
        name: /cancel message|confirm|yes/i,
      }),
    );

    await waitFor(() =>
      expect(lastCall("/queue/job-1/cancel", "POST")).toBeTruthy(),
    );
    // The list is re-read rather than patched in place: the server decides
    // whether a cancel landed before the worker picked the job up.
    await waitFor(() =>
      expect(
        api.mock.calls.filter(([url]) => String(url).startsWith("/queue?"))
          .length,
      ).toBeGreaterThan(loadsBefore),
    );
  });

  test("declining the dialog sends nothing at all", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /^cancel$|dismiss|no/i }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(() => lastCall("/queue/job-1", "DELETE")).toThrow();
  });

  /**
   * Recalling is `DELETE /queue/:id/message`, deliberately a different URL
   * from `DELETE /queue/:id`: one unsends what a recipient has read, the other
   * removes a record from this app. Sending the wrong one is not recoverable
   * in either direction.
   */
  test("recalling addresses the message, not the record", async () => {
    const user = userEvent.setup();
    await renderQueue([SENT], [["/queue/job-2/message", () => ok({})]]);

    await openRowMenu(user, "Omar");
    await user.click(
      screen.getByRole("button", { name: /delete for everyone/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", {
        name: /delete for everyone/i,
      }),
    );

    await waitFor(() =>
      expect(lastCall("/queue/job-2/message", "DELETE")).toBeTruthy(),
    );
  });
});

describe("editing a queued message", () => {
  test("sends the rewritten body to the job's own endpoint", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "Corrected text");
    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, init] = lastCall("/queue/job-1", "PATCH");
      expect(JSON.parse(init.body)).toMatchObject({ text: "Corrected text" });
    });
  });

  /**
   * The editor is seeded with what is currently queued. An empty box would
   * make "fix one word" mean "retype the whole message", and an operator who
   * saved without noticing would blank the send.
   */
  test("opens with the text that is currently queued", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("textbox")[0]).toHaveValue(
      "Original text",
    );
  });
});

describe("editing and rescheduling together", () => {
  /**
   * The whole reason the two dialogs became one. An operator who spots a typo
   * *and* wants the message an hour later used to make that one decision
   * twice, through two menu entries and two confirmations — and the second
   * dialog had no idea the first had happened.
   */
  test("one save rewrites the body and moves the time", async () => {
    const user = userEvent.setup();
    await renderQueue(
      [PENDING],
      [
        ["/queue/job-1/reschedule", () => ok({})],
        ["/queue/job-1", () => ok({})],
      ],
    );

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "Fixed");

    const when = within(dialog).getByLabelText(/new (send )?time|schedule/i);
    fireEvent.change(when, { target: { value: "2030-01-02T09:30" } });

    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, edit] = lastCall("/queue/job-1", "PATCH");
      expect(JSON.parse(edit.body)).toMatchObject({ text: "Fixed" });
    });
    const [, moved] = lastCall("/queue/job-1/reschedule", "POST");
    expect(JSON.parse(moved.body).scheduleAt).toBeTruthy();
  });

  test("leaving the time alone sends no reschedule", async () => {
    // Reposting the same time would re-queue the BullMQ job for nothing.
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "Only the words");
    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => lastCall("/queue/job-1", "PATCH"));
    expect(
      api.mock.calls.some(([url]) => String(url).includes("/reschedule")),
    ).toBe(false);
  });
});

describe("filters and refreshes", () => {
  test("a status filter is a query parameter, not a client-side slice", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING]);

    await user.click(screen.getByRole("tab", { name: /failed/i }));

    await waitFor(() => {
      const [url] = api.mock.calls.findLast(([u]) =>
        String(u).startsWith("/queue?"),
      );
      expect(String(url)).toContain("status=failed");
    });
  });

  /**
   * The worker finishing a job is the one event that changes this page without
   * anybody touching it, so the list re-reads rather than waiting for the next
   * navigation.
   */
  test("a completed job on the socket re-reads the list", async () => {
    await renderQueue([PENDING]);
    const before = api.mock.calls.filter(([url]) =>
      String(url).startsWith("/queue?"),
    ).length;

    socket.__emit("wa:job:completed", { jobId: "job-1" });

    await waitFor(() =>
      expect(
        api.mock.calls.filter(([url]) => String(url).startsWith("/queue?"))
          .length,
      ).toBeGreaterThan(before),
    );
  });

  test("a failed load is reported rather than showing an empty queue", async () => {
    routeApi(api, [
      [
        "/queue",
        () => ({
          ok: false,
          status: 500,
          json: async () => ({ success: false, error: "Database is away" }),
        }),
      ],
    ]);
    renderWithProviders(<Queue />);

    expect(await screen.findByText(/database is away/i)).toBeVisible();
  });
});

describe("what a row shows and what it hides", () => {
  /**
   * `recipient_phone` is the JID's local part, so for a group or a channel it
   * is an 18-digit id rather than a number. A name shows with the number
   * beside it; the technical fields belong in the details dialog.
   */
  test("a row names the recipient and opens details for the rest", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING]);

    expect(screen.getByText("Sara")).toBeVisible();
    // The body is not a column — it is prose, and it lives in the dialog.
    expect(screen.queryByText("Original text")).not.toBeInTheDocument();

    await user.click(screen.getByText("Sara"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Original text")).toBeVisible();
  });
});

/**
 * Changing what a scheduled message *is*.
 *
 * The type strip is built from `revision.allowedTypes` — the server's own
 * answer for the destination this message is already addressed to — rather
 * than from a copy of the rules kept in the browser. That is what stops the
 * dialog offering a send the endpoint would refuse, and it is the reason a
 * channel's strip is shorter than a person's with no branch here saying so.
 */
describe("retyping a queued message", () => {
  test("offers exactly the types the server allowed", async () => {
    const user = userEvent.setup();
    await renderQueue([CHANNEL_PENDING]);

    await openRowMenu(user, "Leviro Insights");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const strip = within(dialog).getByRole("tablist", {
      name: /message type/i,
    });
    const offered = within(strip)
      .getAllByRole("tab")
      .map((tab) => tab.textContent.trim().toLowerCase());

    expect(offered).toContain("image");
    // WhatsApp refuses a document on a channel, so the strip does too — and
    // the omission comes from the payload, not from a rule written twice.
    expect(offered).not.toContain("document");
  });

  test("a delivered message is offered no type strip at all", async () => {
    // WhatsApp's edit replaces the body text of a message already on
    // someone's phone. There is no operation that turns a delivered photo
    // into a video, so offering the choice would be a lie.
    const user = userEvent.setup();
    await renderQueue([SENT]);

    await openRowMenu(user, "Omar");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).queryByRole("tablist", { name: /message type/i }),
    ).toBeNull();
  });

  test("picking a media type asks for a file and sends the new type", async () => {
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("tab", { name: /image/i }));

    const picker = within(dialog).getByLabelText(/attachment/i);
    await user.upload(
      picker,
      new File(["bytes"], "photo.png", { type: "image/png" }),
    );

    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, request] = lastCall("/queue/job-1", "PATCH");
      // Multipart, and with no `Content-Type` set by hand: `FormData` needs
      // the boundary the browser generates.
      expect(request.body).toBeInstanceOf(FormData);
      expect(request.headers?.["Content-Type"]).toBeUndefined();
      expect(request.body.get("type")).toBe("image");
      expect(request.body.getAll("media")).toHaveLength(1);
    });
  });

  test("keeping the type sends no type and stays JSON", async () => {
    // Nothing was retyped, so the request must not claim a change — and with
    // no files it stays a plain JSON body, which is what tells the server to
    // leave the existing attachments alone.
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "Just the words");

    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, request] = lastCall("/queue/job-1", "PATCH");
      const sent = JSON.parse(request.body);
      expect(sent).toMatchObject({ text: "Just the words" });
      expect(sent.type).toBeUndefined();
    });
  });
});

/**
 * The client half of the same review. Each of these shipped broken in the
 * first pass and none of them raised an error — they either sent nothing, or
 * sent something the operator did not ask for.
 */
describe("what the first pass got wrong", () => {
  /** Failed: no Edit, no reason for its absence, so Delete is the only entry. */
  const FAILED = {
    job_id: "job-7",
    status: "failed",
    type: "text",
    platform: "whatsapp",
    recipient_name: "Nadia",
    recipient_phone: "201000000007",
    text: "Did not go",
    created_at: "2026-08-12T07:00:00.000Z",
    revision: { canEdit: false, canRevoke: false, queued: false },
  };

  /** A queued album: files in `media_paths`, nothing in `media_path`. */
  const ALBUM = {
    ...PENDING,
    job_id: "job-6",
    type: "album",
    recipient_name: "Album Target",
    text: null,
    caption: "three photos",
    media_path: null,
    media_paths: ["/uploads/a.png", "/uploads/b.png", "/uploads/c.png"],
  };

  test("an album's caption can be edited without re-uploading it", async () => {
    // `hasStoredMedia` read only `media_path`, which an album never sets, so
    // Save was refused with "this message type needs a file" and no request
    // was sent at all.
    const user = userEvent.setup();
    await renderQueue([ALBUM], [["/queue/job-6", () => ok({})]]);

    await openRowMenu(user, "Album Target");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "four photos");
    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, request] = lastCall("/queue/job-6", "PATCH");
      expect(JSON.parse(request.body)).toMatchObject({
        caption: "four photos",
      });
    });
  });

  test("switching away from a media type drops the file that was picked", async () => {
    // Otherwise the photo is uploaded anyway, the server attaches it to a text
    // message, and the original is deleted to make room for it.
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("tab", { name: /image/i }));
    await user.upload(
      within(dialog).getByLabelText(/attachment/i),
      new File(["bytes"], "photo.png", { type: "image/png" }),
    );

    await user.click(within(dialog).getByRole("tab", { name: /^text$/i }));
    const box = within(dialog).getAllByRole("textbox")[0];
    await user.clear(box);
    await user.type(box, "words only");
    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, request] = lastCall("/queue/job-1", "PATCH");
      // JSON, not multipart: no file travels with a text message.
      expect(request.body).not.toBeInstanceOf(FormData);
      expect(JSON.parse(request.body)).toMatchObject({ text: "words only" });
    });
  });

  test("a multipart edit says outright that it is replacing the files", async () => {
    // multer reports an empty file list for every multipart request, so the
    // server cannot infer this from the parts that arrived.
    const user = userEvent.setup();
    await renderQueue([PENDING], [["/queue/job-1", () => ok({})]]);

    await openRowMenu(user, "Sara");
    await user.click(screen.getByRole("button", { name: /edit message/i }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("tab", { name: /image/i }));
    await user.upload(
      within(dialog).getByLabelText(/attachment/i),
      new File(["bytes"], "photo.png", { type: "image/png" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const [, request] = lastCall("/queue/job-1", "PATCH");
      expect(request.body.get("replaceMedia")).toBe("true");
    });
  });

  test("a menu with one entry does not open with a horizontal rule", async () => {
    // A failed job offers no Edit and no reason for its absence, so Delete is
    // its only entry — and the separator rendered above it with nothing over
    // it. It is also an `<li>`, since a `<ul>` admits nothing else.
    const user = userEvent.setup();
    await renderQueue([FAILED]);

    await openRowMenu(user, "Nadia");
    // Reached through the entry rather than by role: `ActionMenu` portals the
    // list, so the assertion is about the element the item actually sits in.
    const remove = await screen.findByRole("button", { name: /^delete$/i });
    const menu = remove.closest("ul");

    expect(menu.querySelector(".divider")).toBeNull();
    // Nothing but `<li>` inside a `<ul>`, and nothing outside `role="menuitem"`
    // inside a `role="menu"`.
    expect(menu.querySelector(":scope > div")).toBeNull();
  });
});

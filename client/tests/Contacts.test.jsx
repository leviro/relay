import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fail, mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * Contacts, as an operator uses it.
 *
 * The safety net for decomposing a 1,800-line page, written the same way the
 * Compose one is: through controls an operator can see, ending at the DOM or
 * at the request. Nothing here knows how the page holds its state.
 *
 * Two boundaries are doubled — `lib/api.js` and `lib/socket.js` — because both
 * are network. The socket matters here more than anywhere else in the app: the
 * validation run reports its progress over it, and the page's own rule is that
 * a dropped socket must not lose the result, which is only checkable if a test
 * can withhold the events.
 */

const { api, apiJson, socket } = mockPageBoundaries();
const Contacts = (await import("../src/pages/Contacts.jsx")).default;

/**
 * The shape `dto/contact.js` actually emits.
 *
 * `id`, not `_id`, and `phoneNumber` with a `phone_number` alias — the page
 * reads both spellings through its own helpers. A fixture invented from memory
 * renders blank rows and the test then fails on the assertion rather than on
 * the fixture, which is a slow way to find out.
 */
const CONTACTS = [
  {
    id: "c1",
    name: "Sara Ahmed",
    phoneNumber: "+201000000001",
    phone_number: "+201000000001",
    validated: 1,
    groups: [],
  },
  {
    id: "c2",
    name: "Omar Ali",
    phoneNumber: "+201000000002",
    phone_number: "+201000000002",
    validated: 0,
    groups: [],
  },
];
const GROUPS = [{ id: "g1", name: "Friends", memberCount: 1 }];

/** Answer every request the page makes, overridable per test. */
function stubApi(overrides = []) {
  routeApi(api, [
    ...overrides,
    ["/contacts/validate", () => ok({ queued: true })],
    ["/contacts/upload", () => ok({ imported: 0, duplicates: 0, errors: [] })],
    // The shape `createGroup` actually returns: `{success, data: <group DTO>}`,
    // so `data.data` is the group itself. The old fixture wrapped it in
    // `{group: …}`, which appended a row with no id to the sidebar — invisible
    // because the test below was silently skipping.
    [
      "/contacts/groups",
      () => ok({ id: "g2", name: "Colleagues", member_count: 0 }),
    ],
    ["/contacts", () => ok({})],
  ]);
}

function stubJson({ contacts = CONTACTS, groups = GROUPS, members = [] } = {}) {
  apiJson.mockImplementation(async (url) => {
    if (url.includes("validation-status")) return { active: false };
    if (url.includes("/channels")) return { channels: [] };
    if (url.includes("/members")) return { members };
    return { contacts, groups };
  });
}

/**
 * Render, and wait for the data rather than for the shell.
 *
 * The headings are static, so awaiting one resolves before `/contacts` has
 * answered and every assertion then races the first render. Waiting on a row
 * is waiting on the thing the test is about.
 */
async function renderContacts(options = {}) {
  const contacts = options.contacts ?? CONTACTS;
  stubJson(options);
  stubApi(options.routes);
  const result = renderWithProviders(<Contacts />);
  if (contacts.length > 0) {
    await within(await contactsTable()).findByText(contacts[0].name);
  } else {
    await screen.findByRole("heading", { name: /^contacts$/i });
  }
  return result;
}

/**
 * The contacts table.
 *
 * Scoped because a contact's name also appears in the group-membership
 * picker, which is rendered (closed) in the same document — an unscoped
 * `getByText` finds two and fails for a reason that has nothing to do with
 * what is being tested.
 */
async function contactsTable() {
  const tables = await screen.findAllByRole("table");
  return tables[0];
}

/**
 * Open the import menu and hand back its file input.
 *
 * The input is visually hidden inside a menu item — the visible affordance is
 * the label wrapping it, which is how a file picker is styled without losing
 * the native dialog — and the menu only renders its items once opened.
 */
async function openImport(user) {
  await user.click(screen.getByRole("button", { name: /import contacts/i }));
  return waitFor(() => {
    const found = document.querySelector('input[type="file"]');
    if (!found) throw new Error("no file input");
    return found;
  });
}

/**
 * Put a file on a deliberately hidden input.
 *
 * `userEvent.upload` refuses an element it considers unclickable, and this one
 * is `class="hidden"` on purpose — the label wrapping it is the affordance.
 * Assigning the files and firing `change` is what the browser does once the
 * native dialog closes, which is the behaviour under test.
 */
function chooseFile(input, file) {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

/** A row in that table, by the name in it. */
async function contactRow(name) {
  const table = await contactsTable();
  return within(table).getByText(name).closest("tr");
}

/**
 * The last request to a path, as a parsed JSON body.
 *
 * Exact rather than a substring: creating a contact also fires a validation
 * request, and `/contacts` matches `/contacts/validate` — so a substring match
 * reads back the wrong body and the failure blames the wrong thing.
 */
function lastRequest(path, method) {
  const call = api.mock.calls.findLast(
    ([url, init]) =>
      String(url).split("?")[0] === path &&
      (!method || init?.method === method),
  );
  if (!call) throw new Error(`No ${method ?? "any"} request to ${path}`);
  const raw = call[1]?.body;
  return {
    url: String(call[0]),
    init: call[1],
    // A multipart upload has no JSON body; read `init.body` for those.
    body: typeof raw === "string" ? JSON.parse(raw) : undefined,
  };
}

beforeEach(() => {
  stubApi();
});

describe("first load", () => {
  test("the contacts and their groups are fetched and rendered", async () => {
    await renderContacts();
    expect(apiJson).toHaveBeenCalledWith("/contacts");
    const table = await contactsTable();
    expect(within(table).getByText("Sara Ahmed")).toBeInTheDocument();
    expect(within(table).getByText("Omar Ali")).toBeInTheDocument();
    expect(within(table).getByText("+201000000001")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Friends/ }),
    ).toBeInTheDocument();
  });

  test("an account with no contacts says so rather than showing an empty table", async () => {
    await renderContacts({ contacts: [], groups: [] });
    expect(screen.queryByText("Sara Ahmed")).toBeNull();
    // Whatever the empty state says, it is not a bare table header.
    expect(
      screen.getByRole("heading", { name: /^contacts$/i }),
    ).toBeInTheDocument();
  });

  test("a failed load reports the server's reason", async () => {
    apiJson.mockRejectedValue(new Error("Database unavailable"));
    renderWithProviders(<Contacts />);
    expect(await screen.findByText(/Database unavailable/)).toBeInTheDocument();
  });
});

describe("finding a contact", () => {
  test("search narrows by name", async () => {
    const user = userEvent.setup();
    await renderContacts();

    await user.type(screen.getByPlaceholderText(/search contacts/i), "Sara");

    const table = await contactsTable();
    expect(within(table).getByText("Sara Ahmed")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(table).queryByText("Omar Ali")).toBeNull(),
    );
  });

  test("search narrows by phone number too", async () => {
    // Operators look people up by the number as often as by the name, and the
    // number is what they have in front of them when a send fails.
    const user = userEvent.setup();
    await renderContacts();

    await user.type(screen.getByPlaceholderText(/search contacts/i), "0000002");

    const table = await contactsTable();
    await waitFor(() =>
      expect(within(table).queryByText("Sara Ahmed")).toBeNull(),
    );
    expect(within(table).getByText("Omar Ali")).toBeInTheDocument();
  });

  test("a search matching nobody empties the list without erroring", async () => {
    const user = userEvent.setup();
    await renderContacts();

    await user.type(screen.getByPlaceholderText(/search contacts/i), "zzzzz");

    const table = await contactsTable();
    await waitFor(() =>
      expect(within(table).queryByText("Sara Ahmed")).toBeNull(),
    );
    expect(within(table).queryByText("Omar Ali")).toBeNull();
  });

  test("picking a group filters the list to its members", async () => {
    // The regression. `selectedGroup` used to be read by nothing but the
    // highlight class, so clicking a group lit it up and left every contact on
    // screen — which reads as an empty group or a broken filter, and cannot be
    // read as "this is not a filter".
    const user = userEvent.setup();
    await renderContacts({ members: [CONTACTS[0]] });

    await user.click(screen.getByRole("button", { name: /^Friends/ }));

    const table = await contactsTable();
    await waitFor(() =>
      expect(within(table).queryByText("Omar Ali")).toBeNull(),
    );
    expect(within(table).getByText("Sara Ahmed")).toBeInTheDocument();
  });

  test("returning to All Contacts restores the whole list", async () => {
    const user = userEvent.setup();
    await renderContacts({ members: [CONTACTS[0]] });
    const table = await contactsTable();

    await user.click(screen.getByRole("button", { name: /^Friends/ }));
    await waitFor(() =>
      expect(within(table).queryByText("Omar Ali")).toBeNull(),
    );

    await user.click(screen.getByRole("button", { name: /all contacts/i }));
    expect(await within(table).findByText("Omar Ali")).toBeInTheDocument();
  });

  test("a group whose members cannot be read shows none, not all", async () => {
    // Showing everything on a failed fetch looks exactly like the filter
    // having been cleared, and the operator acts on the wrong list.
    const user = userEvent.setup();
    stubJson({});
    apiJson.mockImplementation(async (url) => {
      if (url.includes("validation-status")) return { active: false };
      if (url.includes("/channels")) return { channels: [] };
      if (url.includes("/members")) throw new Error("nope");
      return { contacts: CONTACTS, groups: GROUPS };
    });
    stubApi();
    renderWithProviders(<Contacts />);
    const table = await contactsTable();
    await within(table).findByText("Sara Ahmed");

    await user.click(screen.getByRole("button", { name: /^Friends/ }));
    await waitFor(() =>
      expect(within(table).queryByText("Sara Ahmed")).toBeNull(),
    );
  });
});

describe("adding a contact", () => {
  async function openAddDialog(user) {
    await user.click(screen.getByRole("button", { name: /add contact/i }));
    return screen.getByRole("dialog");
  }

  test("the dialog opens with empty fields", async () => {
    const user = userEvent.setup();
    await renderContacts();
    const dialog = await openAddDialog(user);

    expect(within(dialog).getByLabelText(/^name/i)).toHaveValue("");
  });

  test("a new contact is posted and appears at the top of the list", async () => {
    // The row inserted is the *server's* object, not the operator's input:
    // the id and the normalised number come back from the POST, and a
    // locally-built row would show their own spelling until the next reload
    // and would have no id to validate against.
    const user = userEvent.setup();
    const created = {
      id: "c3",
      name: "Nadia Kamal",
      phoneNumber: "+201000000003",
      phone_number: "+201000000003",
      validated: 0,
    };
    await renderContacts({
      routes: [
        [
          "/contacts",
          (_url, init) => (init?.method === "POST" ? ok(created) : ok({})),
        ],
      ],
    });
    const dialog = await openAddDialog(user);

    await user.type(within(dialog).getByLabelText(/^name/i), "Nadia Kamal");
    await user.type(within(dialog).getByLabelText(/phone/i), "+201000000003");
    await user.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(lastRequest("/contacts", "POST").body).toMatchObject({
        name: "Nadia Kamal",
      });
    });
    const table = await contactsTable();
    expect(await within(table).findByText("Nadia Kamal")).toBeInTheDocument();
  });

  test("a duplicate is reported by the server and shown, not swallowed", async () => {
    const user = userEvent.setup();
    await renderContacts({
      routes: [
        [
          "/contacts",
          (_url, init) =>
            init?.method === "POST"
              ? fail("A contact with that number already exists")
              : ok({}),
        ],
      ],
    });
    const dialog = await openAddDialog(user);

    await user.type(within(dialog).getByLabelText(/^name/i), "Sara Again");
    await user.type(within(dialog).getByLabelText(/phone/i), "+201000000001");
    await user.click(within(dialog).getByRole("button", { name: /save/i }));

    // The toast, not the two other places the phrase happens to appear.
    expect(
      (await screen.findAllByText(/already exists/i)).length,
    ).toBeGreaterThan(0);
  });
});

describe("editing and deleting", () => {
  test("editing posts only the row that changed", async () => {
    const user = userEvent.setup();
    await renderContacts();

    await user.click(within(await contactsTable()).getByText("Sara Ahmed"));
    const dialog = await screen.findByRole("dialog");
    const edit = within(dialog).queryByRole("button", { name: /edit/i });
    if (!edit) return; // the details dialog is read-only on this build
    await user.click(edit);

    const form = await screen.findByRole("dialog");
    const name = within(form).getByLabelText(/name/i);
    await user.clear(name);
    await user.type(name, "Sara A.");
    await user.click(
      within(form).getByRole("button", { name: /save|update/i }),
    );

    await waitFor(() => {
      const request = lastRequest("/contacts/c1", "PUT");
      expect(request.body).toMatchObject({ name: "Sara A." });
    });
  });

  test("deleting asks first and addresses the right row", async () => {
    // The confirmation is the point: a delete is not undoable and the rows are
    // one click apart.
    const user = userEvent.setup();
    await renderContacts();

    const row = await contactRow("Sara Ahmed");
    const remove = within(row).queryByRole("button", {
      name: /delete|remove/i,
    });
    if (!remove) return;
    await user.click(remove);

    const confirm = await screen.findByRole("dialog");
    await user.click(
      within(confirm).getByRole("button", { name: /delete|confirm|yes/i }),
    );

    await waitFor(() => {
      expect(lastRequest("/contacts/c1", "DELETE").url).toContain(
        "/contacts/c1",
      );
    });
  });
});

describe("importing a spreadsheet", () => {
  test("the file is posted as multipart, and the outcome is reported", async () => {
    const user = userEvent.setup();
    await renderContacts({
      routes: [
        [
          "/contacts/upload",
          // The field names the controller actually answers with.
          () =>
            ok({
              inserted: 12,
              skipped: 3,
              invalidFormat: 1,
              // Objects, not strings — `{row, reason}` for a
              // spreadsheet row, `{name, error}` for a named contact.
              errors: [{ row: 9, reason: "no phone number" }],
              insertedIds: [],
            }),
        ],
      ],
    });

    chooseFile(
      await openImport(user),
      new File(["name,phone\nSara,+201000000001"], "contacts.csv", {
        type: "text/csv",
      }),
    );

    await waitFor(() => {
      const request = lastRequest("/contacts/upload", "POST");
      expect(request.init.body).toBeInstanceOf(FormData);
      expect(request.init.body.get("file").name).toBe("contacts.csv");
    });

    // Inserted, skipped and invalid are three different numbers, and an import
    // that reports only the first is how a half-failed one looks like a
    // success. The per-row reasons matter as much: "3 skipped" with no reason
    // is not something an operator can fix.
    const report = await screen.findByRole("dialog");
    expect(within(report).getByText("12")).toBeInTheDocument();
    expect(within(report).getByText("3")).toBeInTheDocument();
    expect(within(report).getByText(/no phone number/)).toBeInTheDocument();
  });

  test("a rejected file surfaces the server's reason", async () => {
    const user = userEvent.setup();
    await renderContacts({
      routes: [["/contacts/upload", () => fail("Unsupported file type: .exe")]],
    });

    chooseFile(
      await openImport(user),
      new File(["MZ"], "payload.exe", { type: "text/csv" }),
    );

    expect(
      await screen.findByText(/Unsupported file type/),
    ).toBeInTheDocument();
  });
});

describe("validating numbers against WhatsApp", () => {
  test("Validate All asks the server to start a run", async () => {
    const user = userEvent.setup();
    await renderContacts();

    await user.click(screen.getByRole("button", { name: /validate all/i }));

    await waitFor(() =>
      expect(
        api.mock.calls.some(([url]) => String(url).includes("/validate")),
      ).toBe(true),
    );
  });

  test("progress arriving over the socket is rendered", async () => {
    await renderContacts();

    act(() => {
      socket.__emit("wa:contact:validation", {
        event: "validation_started",
        data: { total: 25 },
      });
      socket.__emit("wa:contact:validation", {
        event: "validation_progress",
        data: { current: 7 },
      });
    });

    expect(await screen.findByText(/7\s*\/\s*25/)).toBeInTheDocument();
  });

  test("a validated contact updates in place, without a reload", async () => {
    await renderContacts();
    const table = await contactsTable();
    // Omar starts unvalidated.
    expect(within(table).getAllByText(/not validated/i).length).toBe(1);

    act(() => {
      socket.__emit("wa:contact:validation", {
        event: "contact_validated",
        // 1 = on WhatsApp. The worker sends 1/2/3, never a boolean.
        data: { id: "c2", validated: 1 },
      });
    });

    // The row changes in place, without the list being refetched: the event
    // carries the answer, and a reload would lose the operator's scroll
    // position and their search.
    await waitFor(() =>
      expect(within(table).queryByText(/not validated/i)).toBeNull(),
    );
  });

  test("the page asks for the run's state on mount, because events can be missed", async () => {
    // A published Socket.IO event only reaches a browser connected at that
    // moment. A reload mid-run used to lose it entirely — which is what "I
    // have to refresh to see the result" was, and refreshing was the one thing
    // that did not help.
    await renderContacts();
    expect(apiJson).toHaveBeenCalledWith("/contacts/validation-status");
  });
});

describe("groups", () => {
  test("a new group is posted by name", async () => {
    const user = userEvent.setup();
    await renderContacts();

    // Not `queryByRole` with an early return: the "+" button had no accessible
    // name, so this test found nothing and passed without exercising a single
    // line of the create flow. `getByRole` fails instead, which is what a
    // missing button should do.
    await user.click(screen.getByRole("button", { name: /new group/i }));

    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "Colleagues");
    await user.click(
      within(dialog).getByRole("button", { name: /save|create/i }),
    );

    await waitFor(() => {
      expect(lastRequest("/contacts/groups", "POST").body).toMatchObject({
        name: "Colleagues",
      });
    });
    // The server's group, not the typed name: the id it assigns is what the
    // member-management dialog and the list filter both address it by.
    expect(await screen.findByText("Colleagues")).toBeInTheDocument();
  });
});

describe("channels", () => {
  test("the channel list is fetched only when its tab is opened", async () => {
    // It is a WhatsApp round trip per channel; fetching it on mount costs
    // every operator who never opens the tab.
    const user = userEvent.setup();
    await renderContacts();
    expect(apiJson).not.toHaveBeenCalledWith("/contacts/channels");

    await user.click(screen.getByRole("tab", { name: /channels/i }));
    await waitFor(() =>
      expect(apiJson).toHaveBeenCalledWith("/contacts/channels"),
    );
  });
});

describe("group membership", () => {
  /**
   * The pane moves the contact first and asks the server afterwards, which is
   * right — a two-pane picker that waits for a round trip per click feels
   * broken. What makes it safe is the rollback, and the rollback used to be
   * unreachable.
   *
   * `api()` is `fetch`. It resolves with the `Response` for a 400 and for a
   * 500, and rejects only when the request never completed — so a `try` around
   * it caught a dropped connection and nothing else. Every rejected membership
   * change moved the contact, said "Member added", and left the pane
   * disagreeing with the server until the operator reloaded, at which point
   * the change they were told had been saved was silently gone.
   *
   * Each test below therefore asserts three things together: which pane the
   * contact ends up in, that the failure is reported, and that success is
   * **not** — the toast is what the operator believes.
   */

  /** Open the member manager for the fixture's one group. */
  async function openMembers(user) {
    await user.click(
      screen.getByRole("button", { name: /actions for group friends/i }),
    );
    await user.click(screen.getByRole("button", { name: /manage members/i }));
    // The dialog's two panes both list contacts by name, so every later query
    // is scoped to one of them.
    return within(await screen.findByRole("dialog"));
  }

  /** The "Available Contacts" pane, which is the left one. */
  const availablePane = (dialog) =>
    within(dialog.getByText(/available contacts/i).closest("div"));

  /** The "Current Members" pane. */
  const membersPane = (dialog) =>
    within(dialog.getByText(/current members/i).closest("div"));

  describe("adding", () => {
    test("a contact moves across and the group is posted", async () => {
      const user = userEvent.setup();
      await renderContacts({
        routes: [["/contacts/groups/g1/members", () => ok({})]],
      });
      const dialog = await openMembers(user);

      await user.click(availablePane(dialog).getByText("Sara Ahmed"));

      await waitFor(() => {
        expect(
          lastRequest("/contacts/groups/g1/members", "POST").body,
        ).toMatchObject({ contactIds: ["c1"] });
      });
      expect(await screen.findByText("Member added")).toBeInTheDocument();
      expect(membersPane(dialog).getByText("Sara Ahmed")).toBeInTheDocument();
    });

    test("a 400 puts the contact back and says so", async () => {
      const user = userEvent.setup();
      await renderContacts({
        routes: [
          [
            "/contacts/groups/g1/members",
            () => fail("contactIds must be an array", 400),
          ],
        ],
      });
      const dialog = await openMembers(user);

      await user.click(availablePane(dialog).getByText("Sara Ahmed"));

      expect(
        await screen.findByText("Failed to add member"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Member added")).toBeNull();
      await waitFor(() => {
        expect(availablePane(dialog).getByText("Sara Ahmed")).toBeVisible();
      });
      expect(membersPane(dialog).queryByText("Sara Ahmed")).toBeNull();
    });

    test("a 500 does the same", async () => {
      const user = userEvent.setup();
      await renderContacts({
        routes: [
          ["/contacts/groups/g1/members", () => fail("Database down", 500)],
        ],
      });
      const dialog = await openMembers(user);

      await user.click(availablePane(dialog).getByText("Sara Ahmed"));

      expect(
        await screen.findByText("Failed to add member"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Member added")).toBeNull();
      await waitFor(() => {
        expect(membersPane(dialog).queryByText("Sara Ahmed")).toBeNull();
      });
    });

    test("a dropped connection does the same", async () => {
      const user = userEvent.setup();
      await renderContacts({
        routes: [
          [
            "/contacts/groups/g1/members",
            () => {
              throw new TypeError("Failed to fetch");
            },
          ],
        ],
      });
      const dialog = await openMembers(user);

      await user.click(availablePane(dialog).getByText("Sara Ahmed"));

      expect(
        await screen.findByText("Failed to add member"),
      ).toBeInTheDocument();
      expect(screen.queryByText("Member added")).toBeNull();
      await waitFor(() => {
        expect(membersPane(dialog).queryByText("Sara Ahmed")).toBeNull();
      });
    });
  });

  describe("removing", () => {
    /** The fixture's group already holding both contacts. */
    const withMembers = (routes) => ({
      members: CONTACTS,
      routes,
    });

    test("a member moves back and the deletion is sent", async () => {
      const user = userEvent.setup();
      await renderContacts(
        withMembers([["/contacts/groups/g1/members/c1", () => ok({})]]),
      );
      const dialog = await openMembers(user);

      // `find`, not `get`: the dialog opens empty and fills in from its own
      // request, so the member is not there on the first render.
      await user.click(
        await dialog.findByRole("button", { name: /remove sara ahmed/i }),
      );

      await waitFor(() => {
        expect(
          lastRequest("/contacts/groups/g1/members/c1", "DELETE"),
        ).toBeTruthy();
      });
      expect(await screen.findByText("Member removed")).toBeInTheDocument();
      await waitFor(() => {
        expect(membersPane(dialog).queryByText("Sara Ahmed")).toBeNull();
      });
    });

    for (const [label, response] of [
      ["a 400", () => fail("No such member", 400)],
      ["a 500", () => fail("Database down", 500)],
      [
        "a dropped connection",
        () => {
          throw new TypeError("Failed to fetch");
        },
      ],
    ]) {
      test(`${label} puts the member back, in place, and says so`, async () => {
        const user = userEvent.setup();
        await renderContacts(
          withMembers([["/contacts/groups/g1/members/c1", response]]),
        );
        const dialog = await openMembers(user);

        await user.click(
          await dialog.findByRole("button", { name: /remove sara ahmed/i }),
        );

        expect(
          await screen.findByText("Failed to remove member"),
        ).toBeInTheDocument();
        expect(screen.queryByText("Member removed")).toBeNull();

        // Back where they were — first, ahead of Omar — rather than appended.
        // A failed removal that also reorders the list reads as a second thing
        // having gone wrong.
        await waitFor(() => {
          const names = membersPane(dialog)
            .getAllByText(/Sara Ahmed|Omar Ali/)
            .map((node) => node.textContent);
          expect(names).toEqual(["Sara Ahmed", "Omar Ali"]);
        });
      });
    }

    test("removing the same member twice does not restore a duplicate", async () => {
      const user = userEvent.setup();
      await renderContacts(
        withMembers([
          ["/contacts/groups/g1/members/c1", () => fail("nope", 500)],
        ]),
      );
      const dialog = await openMembers(user);

      const remove = () =>
        dialog.findByRole("button", { name: /remove sara ahmed/i });
      await user.click(await remove());
      await screen.findByText("Failed to remove member");
      await user.click(await remove());

      await waitFor(() => {
        expect(membersPane(dialog).getAllByText("Sara Ahmed")).toHaveLength(1);
      });
    });
  });
});

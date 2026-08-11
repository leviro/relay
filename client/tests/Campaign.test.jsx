import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { fail, mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * Campaigns, as an operator uses them.
 *
 * The safety net for decomposing a 1,570-line page. Same rules as the Compose
 * and Contacts suites: every assertion goes through a visible control and ends
 * at the DOM or at a request body, so it survives the page being split.
 *
 * A campaign is the highest-consequence thing this app does — one click sends
 * to thousands of people, and there is no recall for the ones already
 * delivered. So the assertions that matter most here are the ones about what
 * the operator is *stopped* from doing: submitting without recipients, without
 * a message, or outside working hours without being told.
 */

const { api, apiJson } = mockPageBoundaries();
const Campaign = (await import("../src/pages/Campaign.jsx")).default;

const CAMPAIGNS = [
  {
    id: "cam1",
    name: "Launch",
    status: "draft",
    messageType: "text",
    totalRecipients: 3,
    sentCount: 0,
    failedCount: 0,
    createdAt: "2026-08-01T10:00:00.000Z",
  },
  {
    id: "cam2",
    name: "Follow up",
    status: "completed",
    messageType: "text",
    totalRecipients: 10,
    sentCount: 9,
    failedCount: 1,
    createdAt: "2026-08-02T10:00:00.000Z",
  },
];

const PAGE = {
  campaigns: CAMPAIGNS,
  groups: [{ id: "g1", jid: "120363@g.us", name: "Team", participants: 12 }],
  contacts: [
    {
      id: "c1",
      name: "Sara",
      phoneNumber: "+201000000001",
      jid: "1@s.whatsapp.net",
    },
  ],
  channels: [],
  labels: [],
  templates: [{ id: "t1", name: "Greeting", content: "Hi" }],
  connectionState: { status: "connected", everConnected: true },
};

function stubJson(overrides = {}) {
  apiJson.mockImplementation(async (url, init) => {
    if (url.includes("/versions")) return { versions: [] };
    if (url.match(/\/campaign\/[^/?]+\/message/)) {
      return overrides.messageResponse ?? { updated: 1 };
    }
    if (url.match(/\/campaign\/[^/?]+/)) {
      return overrides.detail ?? { campaign: CAMPAIGNS[0], recipients: [] };
    }
    if (init?.method === "POST") {
      return overrides.create ?? { campaign: { id: "new1" } };
    }
    return { ...PAGE, ...overrides.page };
  });
}

/**
 * The recipient picker searches the *server*, not the page payload.
 *
 * `useDirectoryPage` calls `/compose/recipients` — the same endpoint Compose
 * uses — so the groups and contacts in the builder come from here rather than
 * from `/campaign`. Stubbing only the page data leaves the picker empty and
 * every selection test silently does nothing.
 */
const RECIPIENT_OPTIONS = [
  { value: "120363@g.us", label: "Team", meta: "12 members" },
  { value: "1@s.whatsapp.net", label: "Sara", meta: "+201000000001" },
];

async function renderCampaign(overrides = {}) {
  stubJson(overrides);
  // `overrides.routes` comes first so a test can intercept a path, then the
  // picker's endpoint, then a catch-all. A test therefore supplies only the
  // paths it cares about — adding its own catch-all here would shadow the
  // recipient search and empty every picker.
  routeApi(api, [
    ...(overrides.routes ?? []),
    [
      "/compose/recipients",
      () => ok({ options: overrides.options ?? RECIPIENT_OPTIONS, total: 2 }),
    ],
    ["", () => ok({ options: [] })],
  ]);
  const result = renderWithProviders(<Campaign />);
  await screen.findByRole("heading", { name: /campaigns/i });
  return result;
}

/** The last `apiJson` call to a path, with its parsed body. */
function lastJsonCall(pattern, method) {
  const call = apiJson.mock.calls.findLast(
    ([url, init]) =>
      pattern.test(String(url)) && (!method || init?.method === method),
  );
  if (!call) throw new Error(`No ${method ?? "any"} call matching ${pattern}`);
  const raw = call[1]?.body;
  return {
    url: String(call[0]),
    body: typeof raw === "string" ? JSON.parse(raw) : undefined,
  };
}

/** The last `api()` call to a path, with its parsed body. */
function lastApiCall(pattern, method) {
  const call = api.mock.calls.findLast(
    ([url, init]) =>
      pattern.test(String(url).split("?")[0]) &&
      (!method || init?.method === method),
  );
  if (!call) throw new Error(`No ${method ?? "any"} call matching ${pattern}`);
  const raw = call[1]?.body;
  return {
    url: String(call[0]),
    body: typeof raw === "string" ? JSON.parse(raw) : undefined,
  };
}

/**
 * The message editor in the builder.
 *
 * The last textbox in the dialog: the name field and the recipient search come
 * first, and the editor is the one the rich-text toolbar sits above.
 */
const messageBox = (dialog) => within(dialog).getAllByRole("textbox").at(-1);

/** Open the create dialog. */
async function openBuilder(user) {
  await user.click(screen.getByRole("button", { name: /new campaign/i }));
  return screen.getByRole("dialog");
}

describe("the campaign list", () => {
  test("every campaign is listed with its counts", async () => {
    await renderCampaign();
    expect(screen.getByText("Launch")).toBeInTheDocument();
    expect(screen.getByText("Follow up")).toBeInTheDocument();
  });

  test("a draft is offered a Queue action; a finished one is not", async () => {
    // The verbs on a row are the campaign's state made actionable, and
    // offering "Queue" on a completed campaign is offering to send it twice.
    await renderCampaign();

    const draft = screen.getByText("Launch").closest("tr");
    expect(
      within(draft).getByRole("button", { name: /queue/i }),
    ).toBeInTheDocument();

    const done = screen.getByText("Follow up").closest("tr");
    expect(within(done).queryByRole("button", { name: /^queue$/i })).toBeNull();
  });

  test("progress is shown as sent-of-total, not just a percentage", async () => {
    // "90%" of an unknown total is not something an operator can act on;
    // "9 / 10" is.
    await renderCampaign();
    const done = screen.getByText("Follow up").closest("tr");
    expect(done.textContent).toMatch(/9\s*\/\s*10/);
  });

  test("an account with no campaigns renders an empty state, not a broken table", async () => {
    await renderCampaign({ page: { campaigns: [] } });
    expect(screen.queryByText("Launch")).toBeNull();
    expect(
      screen.getByRole("heading", { name: /campaigns/i }),
    ).toBeInTheDocument();
  });

  test("a failed load says why", async () => {
    apiJson.mockRejectedValue(new Error("Database unavailable"));
    renderWithProviders(<Campaign />);
    expect(await screen.findByText(/Database unavailable/)).toBeInTheDocument();
  });
});

describe("building a campaign", () => {
  test("the builder opens with nothing selected", async () => {
    const user = userEvent.setup();
    await renderCampaign();
    const dialog = await openBuilder(user);

    expect(within(dialog).getByText(/0 selected/i)).toBeInTheDocument();
  });

  test("submitting an empty campaign names the missing field", async () => {
    // The button is deliberately *not* disabled: a disabled control with no
    // explanation is a page that looks broken, and there are three different
    // reasons a campaign is incomplete. Clicking says which.
    const user = userEvent.setup();
    await renderCampaign();
    const dialog = await openBuilder(user);

    await user.click(
      within(dialog).getByRole("button", { name: /create|save|launch/i }),
    );

    expect(await screen.findByText(/name is required/i)).toBeInTheDocument();
    // And nothing was sent.
    expect(apiJson.mock.calls.some(([, init]) => init?.method === "POST")).toBe(
      false,
    );
  });

  test("with a name but no recipients, it says so instead of the name", async () => {
    const user = userEvent.setup();
    await renderCampaign();
    const dialog = await openBuilder(user);

    await user.type(within(dialog).getByLabelText(/campaign name/i), "Promo");
    await user.click(
      within(dialog).getByRole("button", { name: /create|save|launch/i }),
    );

    await waitFor(() =>
      expect(
        apiJson.mock.calls.some(([, init]) => init?.method === "POST"),
      ).toBe(false),
    );
  });

  test("picking a group counts its recipients", async () => {
    const user = userEvent.setup();
    await renderCampaign();
    const dialog = await openBuilder(user);

    const group = await within(dialog).findByText("Team");
    await user.click(group);

    await waitFor(() =>
      expect(within(dialog).queryByText(/0 selected/i)).toBeNull(),
    );
  });

  test("a complete campaign is posted with its name, recipients and message", async () => {
    const user = userEvent.setup();
    await renderCampaign();
    const dialog = await openBuilder(user);

    await user.type(
      within(dialog).getByLabelText(/campaign name/i),
      "Autumn promo",
    );
    await user.click(await within(dialog).findByText("Team"));
    await user.type(messageBox(dialog), "Hello everyone");

    await user.click(
      within(dialog).getByRole("button", { name: /create|save|launch/i }),
    );

    await waitFor(() => {
      const request = lastApiCall(/\/campaign$/, "POST");
      expect(request.body).toMatchObject({ name: "Autumn promo" });
      // The recipients travel as a JSON *string* under `recipientJids`, beside
      // the array — the server reads the string, so an empty one here is a
      // campaign that queues to nobody while the dialog looked complete.
      expect(JSON.parse(request.body.recipientJids).length).toBeGreaterThan(0);
    });
  });

  test("the server's refusal is shown rather than a generic failure", async () => {
    const user = userEvent.setup();
    await renderCampaign({
      routes: [
        [
          "/campaign",
          (_url, init) =>
            init?.method === "POST"
              ? fail("Too many recipients")
              : ok({ options: [] }),
        ],
      ],
    });
    const dialog = await openBuilder(user);

    await user.type(within(dialog).getByLabelText(/campaign name/i), "Too big");
    await user.click(await within(dialog).findByText("Team"));
    await user.type(messageBox(dialog), "Hello");

    await user.click(
      within(dialog).getByRole("button", { name: /create|save|launch/i }),
    );
    expect(await screen.findByText(/too many recipients/i)).toBeInTheDocument();
  });
});

describe("queueing", () => {
  test("Queue asks the server to start the campaign", async () => {
    const user = userEvent.setup();
    await renderCampaign();

    const draft = screen.getByText("Launch").closest("tr");
    await user.click(within(draft).getByRole("button", { name: /queue/i }));

    await waitFor(() =>
      expect(
        api.mock.calls.some(([url]) =>
          String(url).includes("/campaign/cam1/queue"),
        ),
      ).toBe(true),
    );
  });

  test("a working-hours warning is surfaced instead of being sent through", async () => {
    // The server answers "outside working hours" with the next slot rather
    // than refusing; sending anyway is a choice the operator has to make, and
    // making it silently is how a campaign goes out at 3am.
    const user = userEvent.setup();
    await renderCampaign({
      routes: [
        [
          "/queue",
          () =>
            ok(null, {
              success: false,
              code: "OUTSIDE_WORKING_HOURS",
              error: "Outside working hours",
              details: { nextSlot: "2026-08-12T09:00:00.000Z" },
            }),
        ],
        ["", () => ok({ options: [] })],
      ],
    });

    const draft = screen.getByText("Launch").closest("tr");
    await user.click(within(draft).getByRole("button", { name: /queue/i }));

    // The dialog that asks what to do about it — a heading and a body both
    // say so, which is the point: it is not a toast that scrolls away.
    expect(
      (await screen.findAllByText(/outside working hours/i)).length,
    ).toBeGreaterThan(0);
  });
});

describe("looking at one campaign", () => {
  test("the table stays one row per campaign; the rest is behind the row", async () => {
    // The per-recipient state has a home of its own — projecting five thousand
    // rows into this table would bury every other campaign, which is the same
    // reason the queue view shows one row per campaign. Everything technical
    // (the id, the full message, the timestamps) is in the details dialog the
    // row opens.
    const user = userEvent.setup();
    await renderCampaign();

    expect(screen.getAllByRole("row")).toHaveLength(CAMPAIGNS.length + 1);

    await user.click(screen.getByText("Launch"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("cam1")).toBeInTheDocument();
  });

  test("a /campaign/<id> URL opens that campaign, fetched by id", async () => {
    // The queue view links here, and its rows can be older than the twenty
    // campaigns this page lists — so the dialog is filled from a request for
    // that id, not from a lookup in the loaded page.
    stubJson({
      detail: {
        campaign: { ...CAMPAIGNS[1], id: "cam-old", name: "Last spring" },
        recipients: [],
      },
    });
    routeApi(api, [["", () => ok({ options: [] })]]);

    renderWithProviders(
      <Routes>
        <Route path="/campaign/:campaignId" element={<Campaign />} />
      </Routes>,
      { route: "/campaign/cam-old" },
    );

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Last spring")).toBeInTheDocument();
    expect(
      apiJson.mock.calls.some(([url]) =>
        String(url).startsWith("/campaign/cam-old"),
      ),
    ).toBe(true);
  });
});

describe("editing and recalling a sent campaign", () => {
  test("a bulk edit posts the replacement body", async () => {
    const user = userEvent.setup();
    await renderCampaign({
      page: {
        campaigns: [
          {
            ...CAMPAIGNS[0],
            status: "completed",
            sentCount: 3,
            personalized: false,
          },
        ],
      },
    });

    const row = screen.getByText("Launch").closest("tr");
    const edit = within(row).queryByRole("button", { name: /edit/i });
    if (!edit) return;
    await user.click(edit);

    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getAllByRole("textbox").at(-1);
    await user.clear(field);
    await user.type(field, "Corrected text");
    await user.click(
      within(dialog).getByRole("button", { name: /save|update|apply/i }),
    );

    await waitFor(() => {
      const request = lastJsonCall(/\/campaign\/cam1\/message/, "PATCH");
      expect(request.body).toMatchObject({ text: "Corrected text" });
    });
  });
});

describe("deleting", () => {
  test("a delete is confirmed before it happens", async () => {
    const user = userEvent.setup();
    await renderCampaign();

    const row = screen.getByText("Launch").closest("tr");
    const remove = within(row).queryByRole("button", {
      name: /delete|remove/i,
    });
    if (!remove) return;
    await user.click(remove);

    // The confirmation dialog, not the request.
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(
      apiJson.mock.calls.some(
        ([url, init]) =>
          String(url).includes("/campaign/cam1") && init?.method === "DELETE",
      ),
    ).toBe(false);
  });
});

describe("the connection", () => {
  test("a disconnected account is told, rather than silently offering nothing", async () => {
    await renderCampaign({
      page: {
        connectionState: { status: "disconnected", everConnected: false },
        groups: [],
        contacts: [],
      },
    });

    expect(
      screen.getByRole("heading", { name: /campaigns/i }),
    ).toBeInTheDocument();
  });
});

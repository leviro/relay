import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The private-endpoint opt-in, as an operator meets it.
 *
 * The flag already travelled from the form to the server before this page
 * knew about it — the backend stored it, the DTO returned it — but there
 * was no way to set it without editing a database row. What is under test
 * here is the only half that was missing: the toggle exists for the
 * providers it applies to, it reaches the server in the create payload,
 * and editing a destination restores it from the hints the server returns.
 */

const { api, apiJson } = mockPageBoundaries();
const Backups = (await import("../src/pages/Backups.jsx")).default;

const EMPTY_LIST = {
  destinations: [],
  runs: [],
  tokens: [],
  googleRedirectUri: "",
};

function destination(overrides = {}) {
  return {
    id: "dest-1",
    name: "Nightly MinIO",
    provider: "s3",
    enabled: true,
    pathTemplate: "leviro-relay/{{YYYY}}/{{MM}}",
    nameTemplate: "backup-{{datetime}}.tar.gz",
    contents: { database: true, gallery: true, uploads: false },
    schedule: { enabled: true, cron: "0 3 * * *", timezone: "UTC" },
    retentionDays: 30,
    credentialHints: {
      bucket: "wa-backups",
      region: "eu-central-1",
      allowPrivateEndpoint: "true",
    },
    configured: true,
    lastRunAt: null,
    lastStatus: "never",
    lastError: null,
    lastSizeBytes: null,
    lastLocation: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

async function renderBackups(list = EMPTY_LIST) {
  apiJson.mockResolvedValue(list);
  renderWithProviders(<Backups />);
  await screen.findByText("Backups");
}

async function openCreate(user) {
  await user.click(screen.getByRole("button", { name: "New destination" }));
  await screen.findByText("New backup destination");
}

/** The request body of the last `api()` call to a path with a method. */
function lastBody(fragment, method) {
  const call = api.mock.calls.findLast(
    ([url, init]) => String(url).includes(fragment) && init?.method === method,
  );
  return JSON.parse(call[1].body);
}

describe("the private-endpoint toggle", () => {
  beforeEach(() => {
    api.mockReset();
    apiJson.mockReset();
  });

  test("is offered for S3 and R2, and not for Google Drive", async () => {
    const user = userEvent.setup();
    await renderBackups();
    await openCreate(user);

    const toggle = () =>
      screen.queryByRole("checkbox", { name: /Allow a private endpoint/i });

    expect(toggle()).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Cloudflare R2" }));
    expect(toggle()).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Google Drive" }));
    expect(toggle()).not.toBeInTheDocument();
  });

  test("is off by default and travels in the create payload when checked", async () => {
    const user = userEvent.setup();
    await renderBackups();
    routeApi(api, [
      ["/backups", () => ok({ destination: destination({ id: "dest-new" }) })],
    ]);
    await openCreate(user);

    const toggle = screen.getByRole("checkbox", {
      name: /Allow a private endpoint/i,
    });
    expect(toggle).not.toBeChecked();

    await user.type(screen.getByLabelText(/Name/), "Nightly MinIO");
    await user.type(screen.getByLabelText("Access key ID"), "AKIAEXAMPLE");
    await user.type(screen.getByLabelText("Secret access key"), "secret");
    await user.type(screen.getByLabelText("Bucket"), "wa-backups");
    await user.click(toggle);
    await user.click(
      screen.getByRole("button", { name: "Create destination" }),
    );

    await waitFor(() =>
      expect(
        api.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/backups") && init?.method === "POST",
        ),
      ).toBe(true),
    );
    expect(lastBody("/backups", "POST").credentials.allowPrivateEndpoint).toBe(
      true,
    );
  });

  test("editing a destination restores the opt-in from its hints", async () => {
    const user = userEvent.setup();
    await renderBackups({ ...EMPTY_LIST, destinations: [destination()] });

    // The heading renders before the list loads; wait for the card itself.
    await screen.findByText("Nightly MinIO");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await screen.findByText("Edit destination");
    expect(
      screen.getByRole("checkbox", { name: /Allow a private endpoint/i }),
    ).toBeChecked();
  });

  test("editing a destination without the opt-in leaves it off", async () => {
    const user = userEvent.setup();
    await renderBackups({
      ...EMPTY_LIST,
      destinations: [
        destination({
          credentialHints: { bucket: "wa-backups", region: "eu-central-1" },
        }),
      ],
    });

    await screen.findByText("Nightly MinIO");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await screen.findByText("Edit destination");
    expect(
      screen.getByRole("checkbox", { name: /Allow a private endpoint/i }),
    ).not.toBeChecked();
  });
});

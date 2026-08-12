import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockPageBoundaries, ok, routeApi } from "./pageHarness.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

const { api, apiJson } = mockPageBoundaries();
const Gallery = (await import("../src/pages/Gallery.jsx")).default;

/**
 * The gallery's details dialog, which is where a saved clip is identified.
 *
 * The bug worth a test: a `<dialog>` that has been closed is still in the DOM,
 * and a `<video>` inside it keeps playing. Closing this dialog therefore left
 * a clip audible with nothing on screen to pause it — and on a phone, no
 * obvious way to make it stop short of leaving the page. The fix is to unmount
 * the media rather than to pause it, so it also covers Escape and the
 * backdrop; asserting the element is gone is asserting exactly that.
 */

const VIDEO = {
  id: "g1",
  originalName: "58da4feaf830bbfe1fb734f1e70ab4.mp4",
  title: "58da4feaf830bbfe1fb734f1e70ab4.mp4",
  mediaType: "video",
  mimeType: "video/mp4",
  size: 1_572_864,
  sizeLabel: "1.5 MB",
  tags: [],
  usageCount: 0,
  url: "/api/media/gallery/g1/file",
  thumbnailUrl: null,
  createdAt: "2026-08-09T17:31:00.000Z",
};

function stub(items = [VIDEO]) {
  apiJson.mockImplementation(async (url) => {
    // The storage card renders `areas` unconditionally, so the shape matters
    // as much as the numbers.
    if (String(url).includes("storage")) {
      return {
        usedBytes: 4_194_304,
        limitBytes: 4_294_967_296,
        areas: [],
        reclaimable: { orphanUploads: 0, bytes: 0 },
      };
    }
    return { items, usage: { usedBytes: 4_194_304 }, total: items.length };
  });
  routeApi(api, [
    ["/gallery/storage/limit", () => ok({ limitBytes: 4e9 })],
    ["/gallery/storage", () => ok({ usedBytes: 4e6 })],
    ["/gallery/g1", () => ok({ item: { ...VIDEO, title: "Renamed" } })],
    ["/gallery", () => ok({ items, total: items.length })],
  ]);
}

async function openTheClip(user) {
  stub();
  renderWithProviders(<Gallery />);
  // The card's thumbnail is a button wrapping a `<video>`, so it has no text
  // of its own — the row's action menu is the named way in, and it is also
  // the route an operator actually takes to "Details".
  await user.click(
    await screen.findByRole("button", {
      name: new RegExp(`actions for ${VIDEO.title.slice(0, 12)}`, "i"),
    }),
  );
  await user.click(await screen.findByRole("button", { name: /details/i }));
  return screen.findByRole("dialog");
}

describe("closing the details dialog", () => {
  test("takes the video with it, so nothing keeps playing", async () => {
    const user = userEvent.setup();
    const dialog = await openTheClip(user);

    expect(dialog.querySelector("video")).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: /^close$/i }));

    // Unmounted, not merely paused: a closed `<dialog>` is still in the
    // document and its media element keeps its own state. Scoped to the
    // dialog — the grid behind it also holds a `<video>`, but that one is a
    // muted, controls-less poster frame that never plays.
    await waitFor(() => {
      expect(dialog.querySelector("video")).toBeNull();
    });
  });
});

describe("the dialog's buttons", () => {
  test("offers a download of the original file", async () => {
    const user = userEvent.setup();
    const dialog = await openTheClip(user);

    const download = within(dialog).getByRole("link", { name: /download/i });
    expect(download).toHaveAttribute("href", VIDEO.url);
    // `download` with the original name, so the file does not land in the
    // operator's downloads folder called "file".
    expect(download).toHaveAttribute("download", VIDEO.originalName);
  });

  test("save is inert until the name or tags actually change", async () => {
    const user = userEvent.setup();
    const dialog = await openTheClip(user);

    const save = within(dialog).getByRole("button", { name: /save/i });
    // Enabled from the start, "Save" reads as a general-purpose verb with no
    // visible subject — which is exactly the confusion reported.
    expect(save).toBeDisabled();

    const name = within(dialog).getAllByRole("textbox")[0];
    await user.type(name, "-edited");

    expect(save).toBeEnabled();
  });

  test("saving sends the name and tags to the item's own endpoint", async () => {
    const user = userEvent.setup();
    const dialog = await openTheClip(user);

    const name = within(dialog).getAllByRole("textbox")[0];
    await user.clear(name);
    await user.type(name, "Renamed");
    await user.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() => {
      const call = api.mock.calls.findLast(
        ([url, init]) =>
          String(url).includes("/gallery/g1") && init?.method === "PATCH",
      );
      expect(call).toBeTruthy();
      expect(JSON.parse(call[1].body)).toMatchObject({ title: "Renamed" });
    });
  });
});

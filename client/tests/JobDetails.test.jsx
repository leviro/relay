import { jest } from "@jest/globals";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { JobDetailActions } from "../src/components/JobActions.jsx";
import JobDetails from "../src/components/JobDetails.jsx";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * The details dialog, which every surface that lists messages opens.
 *
 * Two things about it are worth pinning, and both were gaps rather than bugs:
 *
 * 1. **It carries the message's verbs.** It was read-only on the reasoning
 *    that the row's own menu already offered them — true of a table, and not
 *    true of the calendar, whose day cards have no menu. A message could be
 *    read there and changed only by finding it again somewhere else.
 * 2. **It shows the picture.** Only gallery media had a thumbnail, and most
 *    scheduled sends do not use the gallery: Compose writes the upload into
 *    `uploads/` and stores its path. So a scheduled photo had a caption, a
 *    type of "image", and no way to see what was about to go out.
 *
 * Which verbs appear is the server's decision, not this component's — the
 * `revision` block on the DTO is the verdict, and the tests below vary it
 * rather than varying the component.
 */

/** A job DTO, in the shape the DTO layer actually emits. */
const job = (overrides = {}) => ({
  id: "1",
  job_id: "job-1",
  platform: "whatsapp",
  jid: "201000000001@s.whatsapp.net",
  recipient_name: "Sara",
  recipient_phone: "201000000001",
  type: "text",
  text: "hello",
  status: "scheduled",
  attempts: 0,
  max_attempts: 5,
  schedule_at: "2026-08-19T07:05:00.000Z",
  created_at: "2026-08-12T07:02:00.000Z",
  gallery_item_ids: [],
  revision: { queued: true, canEdit: true, canRevoke: false, editKind: "text" },
  ...overrides,
});

/** Every handler `useJobActions().handlers(job)` returns, as spies. */
const spyHandlers = (overrides = {}) => ({
  onCancel: jest.fn(),
  onDelete: jest.fn(),
  onStatusDelete: jest.fn(),
  onEdit: jest.fn(),
  onRevoke: jest.fn(),
  // The hook computes this from the job: editable, or still queued and
  // therefore movable.
  canEdit: true,
  showStatusDelete: false,
  ...overrides,
});

/** Render the dialog open, the way a page opens it after a row click. */
function openDetails({ dto = job(), handlers = spyHandlers(), onDone } = {}) {
  const modalRef = createRef();
  const result = renderWithProviders(
    <JobDetails
      modalRef={modalRef}
      job={dto}
      actions={
        <JobDetailActions job={dto} handlers={handlers} onDone={onDone} />
      }
    />,
  );
  // jsdom implements `<dialog>` but nothing opens it for us.
  modalRef.current.show();
  return { ...result, handlers, modalRef };
}

/** The dialog's action row, so a "Cancel" button is never the browser's. */
const actionRow = () =>
  within(screen.getByRole("button", { name: /^close$/i }).closest("div"));

describe("the verbs a queued message offers", () => {
  test("a scheduled message can be edited and cancelled", async () => {
    openDetails();

    // One button, because the dialog behind it holds both the text and the
    // send time.
    expect(
      screen.getByRole("button", { name: /edit message/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^reschedule$/i })).toBeNull();
    expect(
      actionRow().getByRole("button", { name: /^cancel$/i }),
    ).toBeVisible();
    // Nothing has been sent, so there is nothing to recall.
    expect(
      screen.queryByRole("button", { name: /delete for everyone/i }),
    ).toBeNull();
  });

  test("a delivered message inside the recall window offers recall, not cancel", () => {
    openDetails({
      dto: job({
        status: "completed",
        revision: {
          queued: false,
          canEdit: true,
          canRevoke: true,
          editKind: "text",
        },
      }),
    });

    // "Delete for everyone" is WhatsApp's own wording for a recall.
    expect(
      screen.getByRole("button", { name: /delete for everyone/i }),
    ).toBeInTheDocument();
    expect(actionRow().queryByRole("button", { name: /^cancel$/i })).toBeNull();
  });

  test("a message past both windows offers only delete", () => {
    openDetails({
      dto: job({
        status: "completed",
        revision: {
          queued: false,
          canEdit: false,
          canRevoke: false,
          editKind: null,
        },
      }),
      handlers: spyHandlers({ canEdit: false }),
    });

    expect(screen.queryByRole("button", { name: /edit message/i })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /delete for everyone/i }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: /^delete$/i })).toBeVisible();
  });

  test("a campaign row offers none of them", () => {
    // A campaign stands for many sends: cancelling "it" is a campaign
    // operation, and the campaign page is where that verb lives.
    openDetails({ dto: job({ campaign: true, campaignId: "c1" }) });

    expect(screen.queryByRole("button", { name: /edit message/i })).toBeNull();
    expect(actionRow().queryByRole("button", { name: /^cancel$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^delete$/i })).toBeNull();
  });

  test("delete is withheld where the page withheld it", () => {
    // `useJobActions` hands back `onDelete: null` for a Telegram job and for
    // the schedule overview, which has no place for a destructive verb.
    openDetails({ handlers: spyHandlers({ onDelete: null }) });
    expect(screen.queryByRole("button", { name: /^delete$/i })).toBeNull();
  });
});

describe("running a verb", () => {
  test("closes the dialog first, then acts", async () => {
    const user = userEvent.setup();
    const order = [];
    const onDone = jest.fn(() => order.push("closed"));
    const handlers = spyHandlers({
      onCancel: jest.fn(() => order.push("cancelled")),
    });
    openDetails({ handlers, onDone });

    await user.click(actionRow().getByRole("button", { name: /^cancel$/i }));

    // Each of these opens a confirmation of its own, and a confirmation
    // stacked on top of an open details dialog is one layer too many.
    expect(order).toEqual(["closed", "cancelled"]);
  });

  test("calls the handler the page wired, not one of its own", async () => {
    const user = userEvent.setup();
    const handlers = spyHandlers();
    openDetails({ handlers });

    await user.click(screen.getByRole("button", { name: /edit message/i }));

    expect(handlers.onEdit).toHaveBeenCalledTimes(1);
    expect(handlers.onCancel).not.toHaveBeenCalled();
  });
});

describe("the picture", () => {
  test("a queued image shows the upload it is holding", () => {
    openDetails({
      dto: job({
        type: "image",
        media_path: "/state/uploads/media-1.png",
        caption: "under the root",
      }),
    });

    const thumbnail = screen.getByRole("img");
    expect(thumbnail).toHaveAttribute("src", "/api/media/job/job-1/file");
  });

  test("clicking it opens the full image", async () => {
    const user = userEvent.setup();
    openDetails({
      dto: job({ type: "image", media_path: "/state/uploads/media-1.png" }),
    });

    await user.click(screen.getByRole("img").closest("button"));

    // The lightbox renders a second, larger copy of the same source.
    const shown = screen.getAllByRole("img");
    expect(shown.length).toBeGreaterThan(1);
  });

  test("a delivered message shows no queued thumbnail", () => {
    // The queue deletes a message's upload once it is sent, so the URL would
    // 404 and the dialog would render a broken image where a picture was.
    openDetails({
      dto: job({
        type: "image",
        status: "completed",
        media_path: "/state/uploads/media-1.png",
      }),
    });

    expect(screen.queryByRole("img")).toBeNull();
  });

  test("gallery media wins, because it outlives the send", () => {
    openDetails({
      dto: job({
        type: "image",
        media_path: "/state/uploads/media-1.png",
        gallery_item_ids: ["g1"],
      }),
    });

    const images = screen.getAllByRole("img");
    expect(images).toHaveLength(1);
    expect(images[0]).toHaveAttribute("src", "/api/media/gallery/g1/file");
  });

  test("a text message shows nothing at all", () => {
    openDetails();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

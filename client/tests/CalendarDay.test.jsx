import { jest } from "@jest/globals";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import DayDialog from "../src/components/calendar/DayDialog.jsx";
import { eventJobId, eventRecipient } from "../src/lib/calendarEvents.js";
import { renderWithProviders } from "./renderWithProviders.jsx";

/**
 * A day on the calendar, and the message an action on it addresses.
 *
 * The calendar itself cannot be driven here — FullCalendar measures a real
 * layout and jsdom has none — but neither of the two things that can actually
 * be *wrong* lives in it. The dialog is handed a day's events and reports which
 * one was picked, and `eventJobId` decides which job that pick means. Both are
 * plain functions of their input, and both are exercised below.
 *
 * `eventJobId` is the one with teeth. A recurring schedule is drawn as one dot
 * per occurrence, and every occurrence past the first is *computed* — its id
 * exists so FullCalendar can tell two dots apart and matches no row in the
 * database. Reading it would send "cancel this" against a job that does not
 * exist; the operator's actual intent is the series, which is `sourceJobId`.
 */

const EVENT = {
  id: "job-1",
  start: "2026-08-14T09:30:00.000Z",
  extendedProps: {
    jobId: "job-1",
    sourceJobId: "job-1",
    platform: "whatsapp",
    chatKind: "person",
    status: "scheduled",
    messageType: "text",
    recipient: "Sara",
    messageText: "the body",
  },
};

/** The second Friday of a weekly schedule: drawn, computed, unstored. */
const PROJECTED = {
  id: "job-7-2026-08-21",
  start: "2026-08-21T09:30:00.000Z",
  extendedProps: {
    jobId: "job-7-2026-08-21",
    sourceJobId: "job-7",
    platform: "whatsapp",
    chatKind: "group",
    status: "scheduled",
    messageType: "text",
    recurrence: "weekly",
    projected: true,
    recipient: "Team",
  },
};

function renderDay(props = {}) {
  const onOpenEvent = props.onOpenEvent ?? jest.fn();
  const modalRef = createRef();
  renderWithProviders(
    <DayDialog
      modalRef={modalRef}
      selectedDate="2026-08-14T00:00:00.000Z"
      events={[EVENT]}
      onOpenEvent={onOpenEvent}
      {...props}
    />,
  );
  // A closed `<dialog>` is still in the document but out of the accessibility
  // tree entirely, so nothing inside it is reachable by role — which is the
  // correct behaviour and would make every query below pass vacuously. Opened
  // the way the calendar opens it.
  modalRef.current.showModal();
  return { onOpenEvent, modalRef };
}

describe("which job a calendar event addresses", () => {
  test("a projected occurrence addresses its series, not its own drawn id", () => {
    expect(eventJobId(PROJECTED.extendedProps)).toBe("job-7");
    // The distinction the whole helper exists for: the id the operator clicked
    // is not the id the server knows.
    expect(eventJobId(PROJECTED.extendedProps)).not.toBe(PROJECTED.id);
  });

  test("an ordinary event addresses itself", () => {
    expect(eventJobId(EVENT.extendedProps)).toBe("job-1");
  });

  test("falls back to the job id when no source was sent", () => {
    // Older payloads, and any event built before `sourceJobId` was added.
    expect(eventJobId({ jobId: "job-3" })).toBe("job-3");
  });

  test("answers null rather than undefined when there is no job at all", () => {
    expect(eventJobId({})).toBeNull();
    expect(eventJobId(null)).toBeNull();
  });
});

describe("naming the recipient of an event", () => {
  test("uses the name the server resolved", () => {
    expect(eventRecipient({ recipient: "Sara" }, () => "x")).toBe("Sara");
  });

  test("an unnamed chat reads as its kind, never as an id", () => {
    // The server sends no JID, newsletter id or Telegram chat id here, so
    // there is nothing to print — "Channel" places the message, eighteen
    // digits do not.
    const t = (key) => `translated:${key}`;
    expect(eventRecipient({ chatKind: "channel" }, t)).toBe(
      "translated:chatKind.channel",
    );
    expect(eventRecipient({}, t)).toBe("translated:chatKind.unknown");
  });
});

describe("the day's cards", () => {
  test("clicking one reports the event it belongs to", async () => {
    const user = userEvent.setup();
    const { onOpenEvent } = renderDay({ events: [EVENT, PROJECTED] });

    const card = screen.getByRole("article", { name: /team/i });
    await user.click(card);

    // The card hands over `extendedProps`, which is what the page resolves an
    // id from — so the recurring card opens the series.
    expect(onOpenEvent).toHaveBeenCalledWith(PROJECTED.extendedProps);
    expect(eventJobId(onOpenEvent.mock.calls[0][0])).toBe("job-7");
  });

  test("a card is reachable and operable from the keyboard", async () => {
    // It is an `<article>`, not a `<button>`: the tab stop and the
    // Enter/Space handling are bolted on by `rowClickProps`, which is exactly
    // the arrangement that silently stops working. Tabbed to rather than
    // focused directly, because "focusable" and "in the tab order" are
    // different claims and it is the second one that matters. The header's
    // close button is the first stop, so the card is the second.
    //
    // What this does *not* assert is the role, because the card does not
    // claim one — see the note on the element. It is operable and announced
    // as prose, which is what every clickable row in this app does.
    const user = userEvent.setup();
    const { onOpenEvent } = renderDay();

    await user.tab();
    await user.tab();

    const card = screen.getByRole("article", { name: /sara/i });
    expect(card).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onOpenEvent).toHaveBeenCalledWith(EVENT.extendedProps);
  });

  test("a repeating occurrence says so on the card", () => {
    renderDay({ events: [PROJECTED] });
    const card = screen.getByRole("article", { name: /team/i });
    expect(within(card).getByText(/weekly/i)).toBeInTheDocument();
  });

  test("an empty day says so rather than rendering an empty box", () => {
    renderDay({ events: [] });
    expect(screen.queryByRole("article", { name: /sara/i })).toBeNull();
    expect(screen.getByText(/nothing scheduled/i)).toBeInTheDocument();
  });
});

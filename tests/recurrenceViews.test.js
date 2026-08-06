import { jest } from "@jest/globals";

const find = jest.fn();
const telegramFind = jest.fn();

jest.unstable_mockModule("../src/models/MessageQueue.js", () => ({
  MessageQueue: { find },
}));

jest.unstable_mockModule("../src/models/TelegramMessage.js", () => ({
  TelegramMessage: { find: telegramFind },
}));

jest.unstable_mockModule("../src/services/recipientDirectory.js", () => ({
  getRecipientNameMap: jest
    .fn()
    .mockResolvedValue(new Map([["201000000000@s.whatsapp.net", "Customer"]])),
  recipientPhone: (jid) => jid?.split("@")[0],
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const { getUpcomingScheduled } = await import("../src/services/scheduler.js");
const { getCalendarEvents } = await import("../src/services/calendar.js");

const recurringJob = {
  _id: "mongo-root",
  jobId: "series-root",
  seriesId: "series-root",
  jid: "201000000000@s.whatsapp.net",
  type: "text",
  text: "Monthly reminder",
  status: "scheduled",
  recurrence: "monthly",
  recurrenceAnchor: new Date("2026-01-31T10:30:00.000Z"),
  scheduleAt: new Date("2026-01-31T10:30:00.000Z"),
  createdAt: new Date("2026-01-01T10:30:00.000Z"),
};

// The scheduler chains .sort().limit().lean(); the calendar chains
// .sort().lean() (it is bounded by a date range, not a row count).
function queryResult(records) {
  const lean = jest.fn().mockResolvedValue(records);
  return {
    sort: jest.fn().mockReturnValue({
      limit: jest.fn().mockReturnValue({ lean }),
      lean,
    }),
    lean,
  };
}

describe("recurrence projections in schedule views", () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    find.mockReset();
    find.mockReturnValue(queryResult([recurringJob]));
    telegramFind.mockReset();
    telegramFind.mockReturnValue(queryResult([]));
  });

  test("scheduled view shows one row per schedule, not one per occurrence", async () => {
    // A recurring job has exactly one pending send. Projecting the rest filled
    // the list with fifty identical rows and buried every other schedule under
    // one of them.
    const jobs = await getUpcomingScheduled(3);

    expect(jobs.map((job) => new Date(job.schedule_at).toISOString())).toEqual([
      "2026-01-31T10:30:00.000Z",
    ]);
    expect(jobs[0]).toEqual(
      expect.objectContaining({ recurrence: "monthly", projected: false }),
    );
  });

  test("the single row carries the occurrence after it", async () => {
    // What the fifty rows were standing in for: proof that "monthly" means a
    // date, without listing a year of them.
    const [job] = await getUpcomingScheduled(3);
    expect(job.nextOccurrenceAt).toBe("2026-02-28T10:30:00.000Z");
  });

  test("the calendar still expands, because a heat map needs every date", async () => {
    const jobs = await getUpcomingScheduled(3, { expandRecurring: true });
    expect(jobs.map((job) => new Date(job.schedule_at).toISOString())).toEqual([
      "2026-01-31T10:30:00.000Z",
      "2026-02-28T10:30:00.000Z",
      "2026-03-31T10:30:00.000Z",
    ]);
    expect(jobs[1]).toEqual(
      expect.objectContaining({ projected: true, recurrence: "monthly" }),
    );
  });

  test("calendar includes bounded recurring projections", async () => {
    const events = await getCalendarEvents();
    const dates = events
      .slice(0, 3)
      .map((event) => new Date(event.start).toISOString());

    expect(dates).toEqual([
      "2026-01-31T10:30:00.000Z",
      "2026-02-28T10:30:00.000Z",
      "2026-03-31T10:30:00.000Z",
    ]);
    expect(events[1].extendedProps).toEqual(
      expect.objectContaining({ projected: true, recurrence: "monthly" }),
    );
  });
});

import { jest } from "@jest/globals";

const create = jest.fn();
const updateOne = jest.fn();
const deleteOne = jest.fn();
const find = jest.fn();
const findOne = jest.fn();
const findOneAndUpdate = jest.fn();
const addStoredMessageJob = jest.fn();
const inspectStoredMessageJob = jest.fn();
const removeStoredMessageJob = jest.fn();
const replaceStoredMessageJob = jest.fn();

jest.unstable_mockModule("../src/models/MessageQueue.js", () => ({
  MessageQueue: {
    create,
    updateOne,
    deleteOne,
    find,
    findOne,
    findOneAndUpdate,
  },
}));

jest.unstable_mockModule("../src/queues/messageQueue.js", () => ({
  addStoredMessageJob,
  inspectStoredMessageJob,
  removeStoredMessageJob,
  replaceStoredMessageJob,
}));

jest.unstable_mockModule("../src/services/recipientDirectory.js", () => ({
  getRecipientNameMap: jest.fn().mockResolvedValue(new Map()),
  recipientPhone: (jid) => jid?.split("@")[0],
}));

jest.unstable_mockModule("../src/lib/fileCleanup.js", () => ({
  cleanupFile: jest.fn(),
  cleanupFiles: jest.fn(),
}));

jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

const {
  addJob,
  cancelJob,
  markBullJobFailed,
  reconcileBullMessageJobs,
  rescheduleJob,
} = await import("../src/services/queue.js");

function persisted(input) {
  const value = {
    _id: "mongo-id",
    createdAt: new Date("2026-08-01T10:00:00.000Z"),
    maxAttempts: 5,
    ...input,
  };
  return { ...value, toObject: () => value };
}

describe("message queue orchestration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateOne.mockResolvedValue({ modifiedCount: 1 });
    addStoredMessageJob.mockResolvedValue({ id: "bull-job" });
    removeStoredMessageJob.mockResolvedValue(true);
    replaceStoredMessageJob.mockResolvedValue({ id: "bull-job" });
  });

  test("persists and enqueues the same job identity", async () => {
    create.mockImplementation(async (input) => persisted(input));

    const job = await addJob({
      jobId: "6f4de755-c677-4d66-a228-45fd247a36f0",
      jid: "201000000000",
      type: "text",
      text: "hello",
      scheduleAt: "2026-08-02T10:00:00.000Z",
      recurrence: "daily",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "6f4de755-c677-4d66-a228-45fd247a36f0",
        jid: "201000000000@s.whatsapp.net",
        status: "scheduled",
        recurrence: "daily",
        seriesId: "6f4de755-c677-4d66-a228-45fd247a36f0",
        recurrenceAnchor: new Date("2026-08-02T10:00:00.000Z"),
      }),
    );
    expect(addStoredMessageJob).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: job.job_id }),
    );
  });

  test("removes the BullMQ job before marking it cancelled", async () => {
    findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        jobId: "job-1",
        status: "scheduled",
      }),
    });

    await cancelJob("job-1");

    expect(removeStoredMessageJob).toHaveBeenCalledWith("job-1");
    expect(updateOne).toHaveBeenCalledWith(
      { jobId: "job-1" },
      expect.objectContaining({
        $set: expect.objectContaining({ status: "cancelled" }),
      }),
    );
  });

  test("replaces the actual BullMQ job when rescheduling", async () => {
    const existing = {
      jobId: "job-2",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "scheduled",
      scheduleAt: new Date("2026-08-02T10:00:00.000Z"),
    };
    findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(existing),
    });

    const result = await rescheduleJob("job-2", "2026-08-03T10:00:00.000Z");

    expect(replaceStoredMessageJob).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: "job-2",
        status: "scheduled",
        scheduleAt: new Date("2026-08-03T10:00:00.000Z"),
      }),
    );
    expect(result.job_id).toBe("job-2");
  });

  test("rescheduling a recurring job moves the future series anchor", async () => {
    const existing = {
      jobId: "job-recurring",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "scheduled",
      recurrence: "weekly",
      recurrenceAnchor: new Date("2026-08-02T10:00:00.000Z"),
      scheduleAt: new Date("2026-08-02T10:00:00.000Z"),
    };
    findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(existing) });

    await rescheduleJob("job-recurring", "2026-08-04T12:00:00.000Z");

    expect(replaceStoredMessageJob).toHaveBeenCalledWith(
      expect.objectContaining({
        recurrenceAnchor: new Date("2026-08-04T12:00:00.000Z"),
      }),
    );
    expect(updateOne).toHaveBeenCalledWith(
      { jobId: "job-recurring" },
      expect.objectContaining({
        $set: expect.objectContaining({
          recurrenceAnchor: new Date("2026-08-04T12:00:00.000Z"),
        }),
      }),
    );
  });

  test("a terminal failed occurrence still schedules the next recurrence", async () => {
    const failed = {
      jobId: "failed-occurrence",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "failed",
      recurrence: "weekly",
      recurrenceAnchor: new Date("2099-08-02T10:00:00.000Z"),
      scheduleAt: new Date("2099-08-02T10:00:00.000Z"),
      seriesId: "recurring-series",
    };
    findOneAndUpdate.mockReturnValue({
      lean: jest.fn().mockResolvedValue(failed),
    });
    findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    create.mockImplementation(async (input) => persisted(input));

    await markBullJobFailed(
      failed.jobId,
      new Error("delivery failed"),
      5,
      false,
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        recurrence: "weekly",
        recurrenceAnchor: failed.recurrenceAnchor,
        seriesId: "recurring-series",
        parentJobId: failed.jobId,
      }),
    );
    expect(addStoredMessageJob).toHaveBeenCalled();
  });

  test("restores a removed BullMQ job if cancellation persistence fails", async () => {
    const existing = {
      jobId: "job-3",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "scheduled",
    };
    findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(existing) });
    updateOne.mockRejectedValueOnce(new Error("MongoDB unavailable"));

    await expect(cancelJob("job-3")).rejects.toThrow("MongoDB unavailable");

    expect(addStoredMessageJob).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: "job-3" }),
    );
  });

  test("reconciles active MongoDB records missing from BullMQ", async () => {
    const record = {
      jobId: "job-4",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "pending",
    };
    find.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([record]),
        }),
      }),
    });
    inspectStoredMessageJob.mockResolvedValue(null);

    const result = await reconcileBullMessageJobs();

    expect(addStoredMessageJob).toHaveBeenCalledWith(record);
    expect(result).toEqual({
      checked: 1,
      restored: 1,
      finalized: 0,
      recurringRestored: 0,
    });
  });

  test("restores every active record, not just the first page", async () => {
    // This is the case reconciliation exists for: Redis lost with a backlog
    // in MongoDB. Stopping at one page left the remainder visible in the
    // dashboard, absent from BullMQ, and never picked up again — the pass
    // runs once, at worker start.
    const total = 1200;
    const records = Array.from({ length: total }, (_, index) => ({
      _id: index + 1,
      jobId: `job-${index}`,
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "pending",
    }));

    /** Answers a keyset page, and an empty page for the recurring pass. */
    find.mockImplementation((filter) => {
      const isRecurring = filter?.recurrence !== undefined;
      const after = filter?._id?.$gt ?? 0;
      return {
        sort: () => ({
          limit: (size) => ({
            lean: async () =>
              isRecurring
                ? []
                : records.filter((r) => r._id > after).slice(0, size),
          }),
        }),
      };
    });
    inspectStoredMessageJob.mockResolvedValue(null);

    const result = await reconcileBullMessageJobs({ batchSize: 100 });

    expect(result.checked).toBe(total);
    expect(result.restored).toBe(total);
    expect(addStoredMessageJob).toHaveBeenCalledTimes(total);
  });

  test("picks the latest occurrence per series whatever order it scans in", async () => {
    // Paging is keyed on `_id`, so "latest" can no longer come from the
    // query's sort — an older occurrence arriving after a newer one must not
    // win and re-create an occurrence that already exists.
    const series = (jobId, scheduleAt, status) => ({
      _id: jobId,
      jobId,
      seriesId: "series-root",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status,
      recurrence: "daily",
      recurrenceAnchor: new Date(scheduleAt),
      scheduleAt: new Date(scheduleAt),
    });

    find.mockImplementation((filter) => {
      const isRecurring = filter?.recurrence !== undefined;
      const seen = filter?._id?.$gt !== undefined;
      return {
        sort: () => ({
          limit: () => ({
            lean: async () =>
              isRecurring && !seen
                ? [
                    series("older", "2099-08-02T10:00:00.000Z", "completed"),
                    series("newer", "2099-08-03T10:00:00.000Z", "scheduled"),
                  ]
                : [],
          }),
        }),
      };
    });
    findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    create.mockImplementation(async (input) => persisted(input));

    const result = await reconcileBullMessageJobs();

    // The newest occurrence is still scheduled, so the series is healthy and
    // nothing should be created.
    expect(result.recurringRestored).toBe(0);
    expect(create).not.toHaveBeenCalled();
  });

  test("repairs a recurring series interrupted after terminal persistence", async () => {
    const emptyQuery = {
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([]),
        }),
      }),
    };
    const interrupted = {
      jobId: "series-occurrence",
      seriesId: "series-root",
      jid: "201000000000@s.whatsapp.net",
      type: "text",
      text: "hello",
      status: "completed",
      recurrence: "daily",
      recurrenceAnchor: new Date("2099-08-02T10:00:00.000Z"),
      scheduleAt: new Date("2099-08-02T10:00:00.000Z"),
    };
    const recurringQuery = {
      sort: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue([interrupted]),
        }),
      }),
    };
    find.mockReturnValueOnce(emptyQuery).mockReturnValueOnce(recurringQuery);
    findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    create.mockImplementation(async (input) => persisted(input));

    const result = await reconcileBullMessageJobs();

    expect(result.recurringRestored).toBe(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId: "series-root",
        parentJobId: "series-occurrence",
      }),
    );
  });
});

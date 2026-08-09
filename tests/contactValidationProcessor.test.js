import { jest } from "@jest/globals";

const validateContact = jest.fn();

jest.unstable_mockModule("../src/lib/config.js", () => ({
  config: {
    whatsapp: {
      contactLookupMinDelayMs: 20,
      contactLookupJitterMs: 0,
    },
  },
}));
jest.unstable_mockModule("../src/services/contacts.js", () => ({
  default: { validateContact },
}));
jest.unstable_mockModule("../src/lib/logger.js", () => ({
  createLogger: () => ({ warn: jest.fn() }),
}));

const { processContactValidationJob } = await import(
  "../src/workers/contactValidationProcessor.js"
);

describe("WhatsApp contact validation pacing", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    validateContact.mockReset().mockResolvedValue({ exists: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("checks contacts strictly one at a time with a pause between requests", async () => {
    const publisher = { publish: jest.fn().mockResolvedValue(1) };
    const updateProgress = jest.fn().mockResolvedValue(undefined);
    const processing = processContactValidationJob(
      { id: "validation-job", updateProgress },
      ["one", "two", "three"],
      publisher,
    );

    await jest.advanceTimersByTimeAsync(0);
    expect(validateContact).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(19);
    expect(validateContact).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    expect(validateContact).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(20);
    await processing;
    expect(validateContact).toHaveBeenCalledTimes(3);
    expect(validateContact.mock.invocationCallOrder).toEqual(
      [...validateContact.mock.invocationCallOrder].sort((a, b) => a - b),
    );
  });

  test("progress is recorded on the job, not only published", async () => {
    // A published event only reaches a browser that is connected at that
    // moment. The progress on the job is what a page opened mid-run — or one
    // whose socket dropped — can still ask for.
    const publisher = { publish: jest.fn().mockResolvedValue(1) };
    const updateProgress = jest.fn().mockResolvedValue(undefined);

    const processing = processContactValidationJob(
      { id: "validation-job", updateProgress },
      ["one", "two"],
      publisher,
    );
    await jest.advanceTimersByTimeAsync(40);
    await processing;

    expect(updateProgress.mock.calls.map(([value]) => value)).toEqual([
      { current: 1, total: 2 },
      { current: 2, total: 2 },
    ]);
  });

  test("a job double without progress support does not fail the run", async () => {
    // BullMQ jobs have `updateProgress`; nothing else the processor is handed
    // has to, and losing progress reporting must not lose the validation.
    const publisher = { publish: jest.fn().mockResolvedValue(1) };
    const processing = processContactValidationJob(
      { id: "validation-job" },
      ["one"],
      publisher,
    );
    await jest.advanceTimersByTimeAsync(40);
    await expect(processing).resolves.toMatchObject({ total: 1 });
  });
});

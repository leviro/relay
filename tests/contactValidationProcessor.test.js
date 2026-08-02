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
    const processing = processContactValidationJob(
      { id: "validation-job" },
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
});

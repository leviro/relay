import {
  getNextOccurrence,
  getOccurrencesInRange,
  normalizeRecurrence,
} from "../src/lib/recurrence.js";

describe("message recurrence", () => {
  test("normalizes supported recurrence names", () => {
    expect(normalizeRecurrence("WEEKLY")).toBe("weekly");
    expect(normalizeRecurrence("")).toBeNull();
    expect(() => normalizeRecurrence("hourly")).toThrow(
      "Unsupported recurrence",
    );
  });

  test("skips missed daily occurrences after downtime", () => {
    expect(
      getNextOccurrence(
        "daily",
        "2026-08-01T10:30:00.000Z",
        "2026-08-04T12:00:00.000Z",
      ).toISOString(),
    ).toBe("2026-08-05T10:30:00.000Z");
  });

  test("clamps monthly recurrence to the target month's final day", () => {
    expect(
      getNextOccurrence(
        "monthly",
        "2026-01-31T10:30:00.000Z",
        "2026-02-01T00:00:00.000Z",
      ).toISOString(),
    ).toBe("2026-02-28T10:30:00.000Z");
  });

  test("keeps the original monthly anchor after a short month", () => {
    expect(
      getNextOccurrence(
        "monthly",
        "2026-01-31T10:30:00.000Z",
        "2026-03-01T00:00:00.000Z",
      ).toISOString(),
    ).toBe("2026-03-31T10:30:00.000Z");
  });

  test("clamps leap-day yearly recurrence", () => {
    expect(
      getNextOccurrence(
        "yearly",
        "2024-02-29T08:00:00.000Z",
        "2024-03-01T00:00:00.000Z",
      ).toISOString(),
    ).toBe("2025-02-28T08:00:00.000Z");
  });

  test("projects monthly occurrences from the original series anchor", () => {
    expect(
      getOccurrencesInRange("monthly", "2026-01-31T10:30:00.000Z", {
        start: "2026-02-01T00:00:00.000Z",
        end: "2026-04-30T23:59:59.999Z",
      }).map((date) => date.toISOString()),
    ).toEqual([
      "2026-02-28T10:30:00.000Z",
      "2026-03-31T10:30:00.000Z",
      "2026-04-30T10:30:00.000Z",
    ]);
  });
});

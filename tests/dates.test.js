import {
  addDays,
  hoursBetween,
  isValidDate,
  optionalDate,
  requireDate,
  toDate,
  toEpochMs,
  toIso,
  toIsoDay,
} from "../src/lib/dates.js";

describe("date normalization", () => {
  test("parses the shapes MongoDB and Baileys actually produce", () => {
    const iso = "2026-08-02T14:30:00.000Z";
    const epochMs = Date.parse(iso);

    expect(toIso(new Date(iso))).toBe(iso);
    expect(toIso(iso)).toBe(iso);
    expect(toIso(epochMs)).toBe(iso);
    // Baileys reports timestamps in whole seconds.
    expect(toIso(epochMs / 1000)).toBe(iso);
    // ...and numeric strings arrive from query parameters.
    expect(toIso(String(epochMs))).toBe(iso);
    expect(toIso({ $date: iso })).toBe(iso);
  });

  test("returns null instead of Invalid Date for unusable input", () => {
    for (const value of [
      null,
      undefined,
      "",
      "   ",
      "not a date",
      Number.NaN,
      0,
      new Date("nope"),
      {},
      [],
    ]) {
      expect(toDate(value)).toBeNull();
      expect(toIso(value)).toBeNull();
      expect(toEpochMs(value)).toBeNull();
      expect(isValidDate(value)).toBe(false);
    }
  });

  test("toIsoDay reduces a timestamp to a UTC calendar day", () => {
    expect(toIsoDay("2026-08-02T23:59:59.000Z")).toBe("2026-08-02");
    expect(toIsoDay("garbage")).toBeNull();
  });

  test("requireDate throws with a labelled message", () => {
    expect(() => requireDate("garbage", "schedule time")).toThrow(
      "Invalid schedule time",
    );
    expect(requireDate("2026-08-02T00:00:00.000Z")).toBeInstanceOf(Date);
  });

  test("optionalDate distinguishes absent from invalid", () => {
    expect(optionalDate(null)).toBeNull();
    expect(optionalDate("")).toBeNull();
    expect(optionalDate(undefined)).toBeNull();
    expect(() => optionalDate("garbage", "start time")).toThrow(
      "Invalid start time",
    );
  });

  test("arithmetic helpers propagate the null instead of producing NaN", () => {
    expect(addDays("garbage", 1)).toBeNull();
    expect(hoursBetween("garbage", new Date())).toBeNull();
    expect(
      hoursBetween("2026-08-02T00:00:00.000Z", "2026-08-02T06:00:00.000Z"),
    ).toBe(6);
  });
});

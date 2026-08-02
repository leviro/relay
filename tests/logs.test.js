import { describe, expect, test } from "@jest/globals";
import { getLogFilePath } from "../src/services/logs.js";

describe("log file path validation", () => {
  test.each([
    "../logs-archive/app.log",
    "../../etc/passwd.log",
    "/tmp/app.log",
    "nested/app.log",
    "app.txt",
  ])("rejects unsafe filename %s", (filename) => {
    expect(() => getLogFilePath(filename)).toThrow(/Invalid/);
  });
});

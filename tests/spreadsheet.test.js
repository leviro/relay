import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test } from "@jest/globals";
import { config } from "../src/lib/config.js";
import { validateFilePath } from "../src/services/fileParser.js";
import { readSpreadsheetRows } from "../src/services/spreadsheet.js";

// Written by the previous parser's library to exercise existing workbooks.
const xlsxFixture = new URL("./fixtures/contact-import.xlsx", import.meta.url);
const temporaryDirectories = [];

function temporaryDirectory() {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const directory = fs.mkdtempSync(path.join(config.uploadsDir, "sheet-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("bounded spreadsheet parsing", () => {
  test("reads CSV text, quoted fields, and uneven rows under the original headers", async () => {
    const filePath = path.join(temporaryDirectory(), "contacts.csv");
    fs.writeFileSync(
      filePath,
      '\ufeffname,phone,\r\nAlice,+201000000000,"with, comma"\r\n\r\nBob,00123,"line 1\nline 2",ignored\r\nCarol\r\n',
    );

    await expect(readSpreadsheetRows(filePath)).resolves.toEqual([
      { name: "Alice", phone: "+201000000000", column_3: "with, comma" },
      { name: "Bob", phone: "00123", column_3: "line 1\nline 2" },
      { name: "Carol", phone: "", column_3: "" },
    ]);
  });

  test("reads the first XLSX sheet and preserves legacy cell values", async () => {
    const filePath = path.join(temporaryDirectory(), "contacts.xlsx");
    fs.copyFileSync(xlsxFixture, filePath);

    await expect(readSpreadsheetRows(filePath)).resolves.toEqual([
      {
        name: "Alice",
        column_2: "  spaced  ",
        phone: 2,
        date: "2026-09-01T00:00:00.000Z",
        active: false,
      },
      { name: "Bob", column_2: "", phone: "00123", date: "", active: true },
    ]);
  });

  test.each(["csv", "xlsx"])(
    "applies the row and header limits to %s",
    async (extension) => {
      const filePath = path.join(temporaryDirectory(), `contacts.${extension}`);
      if (extension === "csv") {
        fs.writeFileSync(filePath, "name,phone\nAlice,00123\nBob,+20100\n");
      } else {
        fs.copyFileSync(xlsxFixture, filePath);
      }

      await expect(
        readSpreadsheetRows(filePath, { maxRows: 1 }),
      ).rejects.toThrow("Spreadsheet exceeds the 1-row limit");
      await expect(
        readSpreadsheetRows(filePath, { maxColumns: 1 }),
      ).rejects.toThrow("Spreadsheet exceeds the 1-column limit");
    },
  );

  test("rejects sibling paths that only share the uploads prefix", () => {
    expect(validateFilePath("uploads-archive/contacts.csv")).toBe(false);
  });

  test("refuses to read a spreadsheet from outside the uploads directory", async () => {
    await expect(readSpreadsheetRows("../etc/passwd")).rejects.toThrow(
      "Invalid file path",
    );
    await expect(
      readSpreadsheetRows(path.join(config.uploadsDir, "..", "passwd.csv")),
    ).rejects.toThrow("Invalid file path");
  });
});

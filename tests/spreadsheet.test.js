import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "@jest/globals";
import ExcelJS from "exceljs";
import { validateFilePath } from "../src/services/fileParser.js";
import { readSpreadsheetRows } from "../src/services/spreadsheet.js";

const temporaryDirectories = [];

function temporaryDirectory() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wa-sheet-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("bounded spreadsheet parsing", () => {
  test("reads CSV rows using their header names", async () => {
    const filePath = path.join(temporaryDirectory(), "contacts.csv");
    fs.writeFileSync(filePath, "name,phone\nAlice,+201000000000\n");

    await expect(readSpreadsheetRows(filePath)).resolves.toEqual([
      { name: "Alice", phone: "+201000000000" },
    ]);
  });

  test("reads XLSX rows without executing formulas", async () => {
    const filePath = path.join(temporaryDirectory(), "contacts.xlsx");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Contacts");
    sheet.addRow(["name", "phone"]);
    sheet.addRow(["Alice", { formula: "1+1", result: 2 }]);
    await workbook.xlsx.writeFile(filePath);

    await expect(readSpreadsheetRows(filePath)).resolves.toEqual([
      { name: "Alice", phone: 2 },
    ]);
  });

  test("rejects sibling paths that only share the uploads prefix", () => {
    expect(validateFilePath("uploads-archive/contacts.csv")).toBe(false);
  });
});

import { createReadStream } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import { readSheet, SheetNotFoundError } from "read-excel-file/node";
import { config } from "../lib/config.js";

const MAX_ROWS = 10_000;
const MAX_COLUMNS = 200;

function enforceRowLimit(rowCount, maxRows) {
  if (rowCount > maxRows + 1) {
    throw new Error(`Spreadsheet exceeds the ${maxRows}-row limit`);
  }
}

async function readCsvRows(filePath, maxRows) {
  if (typeof filePath !== "string" || filePath.includes("\0")) {
    throw new Error("Invalid file path");
  }
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(config.uploadsDir, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Invalid file path");
  }

  const rows = [];
  // Keep phone numbers as text and accept rows with missing or extra fields.
  const parser = parse({
    bom: true,
    relax_column_count: true,
    relax_quotes: true,
  });
  await pipeline(createReadStream(absolutePath), parser, async (records) => {
    for await (const record of records) {
      enforceRowLimit(rows.length + 1, maxRows);
      rows.push(record);
    }
  });
  return rows;
}

async function readXlsxRows(filePath) {
  if (typeof filePath !== "string" || filePath.includes("\0")) {
    throw new Error("Invalid file path");
  }
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(config.uploadsDir, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Invalid file path");
  }

  try {
    return await readSheet(absolutePath, 1, { trim: false });
  } catch (error) {
    if (error instanceof SheetNotFoundError) {
      throw new Error("No sheets found in file", { cause: error });
    }
    throw error;
  }
}

function plainCellValue(value) {
  if (value instanceof Date) return value.toISOString();
  return value ?? "";
}

/**
 * Read CSV/XLSX uploads using row one as the header. The XLSX reader returns
 * cached formula results and pads all rows to the width of the sheet.
 */
export async function readSpreadsheetRows(
  filePath,
  { maxRows = MAX_ROWS, maxColumns = MAX_COLUMNS } = {},
) {
  if (typeof filePath !== "string" || filePath.includes("\0")) {
    throw new Error("Invalid file path");
  }
  const absolutePath = path.resolve(filePath);
  const relative = path.relative(config.uploadsDir, absolutePath);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error("Invalid file path");
  }

  const extension = path.extname(absolutePath).toLowerCase();
  if (![".csv", ".xlsx"].includes(extension)) {
    throw new Error("Only CSV and XLSX files are supported");
  }

  const records =
    extension === ".csv"
      ? await readCsvRows(absolutePath, maxRows)
      : await readXlsxRows(absolutePath);
  enforceRowLimit(records.length, maxRows);

  const [headerRow = [], ...dataRows] = records;
  const columnCount =
    extension === ".csv"
      ? headerRow.length
      : headerRow.findLastIndex((value) => value !== null) + 1;
  if (columnCount > maxColumns) {
    throw new Error(`Spreadsheet exceeds the ${maxColumns}-column limit`);
  }
  if (columnCount === 0) return [];

  const headers = headerRow.slice(0, columnCount).map((value, index) => {
    return String(plainCellValue(value)).trim() || `column_${index + 1}`;
  });
  const rows = [];
  for (const row of dataRows) {
    const entries = headers.map((header, index) => [
      header,
      plainCellValue(row[index]),
    ]);
    if (entries.every(([, value]) => value === "")) continue;
    rows.push(Object.fromEntries(entries));
  }
  return rows;
}

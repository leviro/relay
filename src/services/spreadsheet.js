import path from "node:path";
import ExcelJS from "exceljs";

const MAX_ROWS = 10_000;
const MAX_COLUMNS = 200;

function plainCellValue(value) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return value;
  if ("result" in value) return plainCellValue(value.result);
  if ("text" in value) return value.text;
  if (Array.isArray(value.richText)) {
    return value.richText.map((part) => part.text || "").join("");
  }
  return String(value);
}

/**
 * Read untrusted CSV/XLSX uploads without SheetJS. Limits keep unexpectedly
 * large workbooks from monopolizing the API process.
 */
export async function readSpreadsheetRows(
  filePath,
  { maxRows = MAX_ROWS, maxColumns = MAX_COLUMNS } = {},
) {
  const extension = path.extname(filePath).toLowerCase();
  if (![".csv", ".xlsx"].includes(extension)) {
    throw new Error("Only CSV and XLSX files are supported");
  }

  const workbook = new ExcelJS.Workbook();
  let worksheet;
  if (extension === ".csv") {
    worksheet = await workbook.csv.readFile(filePath, {
      // ExcelJS otherwise coerces phone-like values to numbers and can drop
      // leading zeroes or a meaningful international "+" prefix.
      map: (value) => value,
    });
  } else {
    await workbook.xlsx.readFile(filePath);
    worksheet = workbook.worksheets[0];
  }
  if (!worksheet) throw new Error("No sheets found in file");
  if (worksheet.rowCount > maxRows + 1) {
    throw new Error(`Spreadsheet exceeds the ${maxRows}-row limit`);
  }

  const headerRow = worksheet.getRow(1);
  const columnCount = Math.min(headerRow.cellCount, worksheet.columnCount);
  if (columnCount === 0) return [];
  if (columnCount > maxColumns) {
    throw new Error(`Spreadsheet exceeds the ${maxColumns}-column limit`);
  }

  const headers = Array.from({ length: columnCount }, (_unused, index) => {
    const value = plainCellValue(headerRow.getCell(index + 1).value);
    return String(value).trim() || `column_${index + 1}`;
  });
  const rows = [];

  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber++) {
    const row = worksheet.getRow(rowNumber);
    const entries = headers.map((header, index) => [
      header,
      plainCellValue(row.getCell(index + 1).value),
    ]);
    if (entries.every(([, value]) => value === "")) continue;
    rows.push(Object.fromEntries(entries));
  }

  return rows;
}

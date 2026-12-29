import { t } from "../i18n";
import { blankResult, checkSheet, csvImportLimits, headerRowOf, isBlankRow, validateCsvBytes, type CsvValidationResult } from "./csv";
import { countKnownHeaders } from "./mapping";
import { readXlsx, type WorkbookSheet } from "./xlsx";

const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** What Excel wrote before 2007, and what it wraps a file with a password in. */
const OLD_EXCEL = [0xd0, 0xcf, 0x11, 0xe0];

function startsWith(bytes: Uint8Array, mark: readonly number[]): boolean {
  return mark.every((byte, index) => bytes[index] === byte);
}

export type SheetFile = CsvValidationResult & {
  /** The names of the sheets that were read, when a file held several. */
  sheets: string[];
};

/** One sheet a month is a common way to keep a ledger, so the ones with the same columns are read as one. */
function joined(sheets: WorkbookSheet[]): { rows: string[][]; names: string[] } {
  const filled = sheets.map(({ name, rows }) => ({ name, rows: rows.filter((row) => !isBlankRow(row)) })).filter(({ rows }) => rows.length > 0);
  const main = filled.find(({ rows }) => countKnownHeaders(rows[headerRowOf(rows)]) >= 2) ?? filled[0];
  if (!main) return { rows: [], names: [] };
  const columns = (rows: string[][]) => rows[headerRowOf(rows)].map((name) => name.trim()).join("\n").trimEnd();
  const alike = filled.filter(({ rows }) => columns(rows) === columns(main.rows));
  return {
    rows: alike.flatMap(({ rows }, index) => index === 0 ? rows : rows.slice(headerRowOf(rows) + 1)),
    names: filled.length > 1 ? alike.map(({ name }) => name) : [],
  };
}

/** Reads a ledger out of a CSV or an Excel file, by what is in it and not by its name. */
export async function readSheetFile(bytes: Uint8Array): Promise<SheetFile> {
  if (bytes.byteLength > csvImportLimits.maxBytes) return { ...blankResult([t("import.csvTooLarge", { max: csvImportLimits.maxBytes / (1024 * 1024) })]), sheets: [] };
  if (startsWith(bytes, OLD_EXCEL)) return { ...blankResult([t("import.oldExcel")]), sheets: [] };
  if (!startsWith(bytes, ZIP)) return { ...validateCsvBytes(bytes), sheets: [] };
  try {
    const { rows, names } = joined(await readXlsx(bytes));
    return { ...checkSheet(rows, []), sheets: names };
  } catch {
    return { ...blankResult([t("import.brokenExcel")]), sheets: [] };
  }
}

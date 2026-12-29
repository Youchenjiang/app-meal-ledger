import { t } from "../i18n";
import { countKnownHeaders } from "./mapping";

export const csvImportLimits = {
  maxBytes: 10 * 1024 * 1024,
  maxRows: 5_000,
} as const;

export type CsvValidationResult = {
  ok: boolean;
  headers: string[];
  rows: string[][];
  rowCount: number;
  errors: string[];
  /** Lines above the names of the columns, such as a title. */
  skippedRows: number;
};

export function blankResult(errors: string[]): CsvValidationResult {
  return { ok: false, headers: [], rows: [], rowCount: 0, errors, skippedRows: 0 };
}

export function isBlankRow(row: string[]): boolean {
  return row.every((cell) => cell.trim() === "");
}

type CsvParserState = {
  rows: string[][];
  errors: string[];
  row: string[];
  field: string;
  quoted: boolean;
  line: number;
  separator: string;
};

function pushCsvField(state: CsvParserState): void {
  state.row.push(state.field);
  state.field = "";
}

function pushCsvRow(state: CsvParserState): void {
  pushCsvField(state);
  if (!isBlankRow(state.row)) state.rows.push(state.row);
  state.row = [];
}

function consumeQuotedCsvCharacter(text: string, index: number, state: CsvParserState): number {
  const character = text[index];
  if (character !== '"') {
    state.field += character;
    if (character === "\n") state.line += 1;
    return index;
  }

  if (text[index + 1] === '"') {
    state.field += '"';
    return index + 1;
  }

  state.quoted = false;
  return index;
}

function consumeUnquotedCsvCharacter(text: string, index: number, state: CsvParserState): number {
  const character = text[index];
  if (character === '"') {
    if (state.field.length === 0) state.quoted = true;
    else state.errors.push(t("import.unexpectedQuote", { line: state.line }));
    return index;
  }
  if (character === state.separator) {
    pushCsvField(state);
    return index;
  }
  if (character === "\r" || character === "\n") {
    pushCsvRow(state);
    state.line += 1;
    return character === "\r" && text[index + 1] === "\n" ? index + 1 : index;
  }
  state.field += character;
  return index;
}

function parseCsv(text: string): { rows: string[][]; errors: string[] } {
  const firstLine = /^[^\n]*/u.exec(text)?.[0] ?? "";
  const separator = firstLine.includes(",") ? "," : ["\t", ";"].find((mark) => firstLine.includes(mark)) ?? ",";
  const state: CsvParserState = { rows: [], errors: [], row: [], field: "", quoted: false, line: 1, separator };
  let skipNextCharacter = false;
  for (let index = 0; index < text.length; index += 1) {
    if (skipNextCharacter) {
      skipNextCharacter = false;
      continue;
    }
    const nextIndex = state.quoted
      ? consumeQuotedCsvCharacter(text, index, state)
      : consumeUnquotedCsvCharacter(text, index, state);
    skipNextCharacter = nextIndex !== index;
  }

  if (state.quoted) state.errors.push(t("import.unclosedQuote", { line: state.line }));
  else if (state.field.length > 0 || state.row.length > 0) pushCsvRow(state);
  return { rows: state.rows, errors: state.errors };
}

function decodeAs(encoding: string, bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// Excel on a Traditional Chinese Windows saves a plain "CSV" as Big5. Bytes that
// are valid UTF-8 are never Big5 by accident, so the order settles it.
function decodeCsv(bytes: Uint8Array): string | null {
  // Excel's "Unicode text", which opens with these two bytes.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.length > 2 ? decodeAs("utf-16le", bytes) : null;
  return decodeAs("utf-8", bytes) ?? decodeAs("big5", bytes);
}

const TITLE_LINES = 10;

/** The row with the names of the columns; some apps write a title or a date range above it. */
export function headerRowOf(rows: string[][]): number {
  if (countKnownHeaders(rows[0]) >= 2) return 0;
  const found = rows.slice(0, TITLE_LINES).findIndex((row) => countKnownHeaders(row) >= 3);
  return Math.max(0, found);
}

/** Cells left off the end of a row are empty ones, and so are blank ones past the last column. */
function asWideAs(row: string[], width: number): string[] {
  if (row.length > width && isBlankRow(row.slice(width))) return row.slice(0, width);
  return row.length < width ? [...row, ...Array.from({ length: width - row.length }, () => "")] : row;
}

export function validateCsvBytes(bytes: Uint8Array): CsvValidationResult {
  if (bytes.byteLength > csvImportLimits.maxBytes) {
    return blankResult(t("import.csvTooLarge", { max: csvImportLimits.maxBytes / (1024 * 1024) }).split("\n"));
  }

  const decoded = decodeCsv(bytes);
  if (decoded === null) {
    return blankResult([t("import.encodingInvalid")]);
  }

  const { rows, errors } = parseCsv(decoded.replace(/^\ufeff/u, ""));
  return checkSheet(rows, errors);
}

/** Finds the names of the columns in the rows of a file, and says what is wrong with it. */
export function checkSheet(rows: string[][], errors: string[]): CsvValidationResult {
  if (rows.length === 0) {
    return blankResult([t("import.needHeader"), ...errors]);
  }

  const skippedRows = headerRowOf(rows);
  // A comma at the end of every line is no column.
  const named = rows[skippedRows].map((header) => header.trim());
  while (named.length > 1 && named[named.length - 1] === "" && rows.slice(skippedRows + 1).every((row) => !row[named.length - 1]?.trim())) named.pop();
  const headers = named.map((header, index) => header || t("import.columnNumber", { number: index + 1 }));
  const normalizedHeaders = headers.map((header) => header.toLocaleLowerCase());
  const duplicateHeaders = normalizedHeaders.filter((header, index) => normalizedHeaders.indexOf(header) !== index);
  const headerErrors = [
    ...errors,
    ...(duplicateHeaders.length > 0 ? [t("import.duplicateHeader")] : []),
    ...(countKnownHeaders(headers) > 0 ? [] : [t("import.unsupportedHeaders")]),
  ];

  const dataRows = rows.slice(skippedRows + 1).map((row) => asWideAs(row, headers.length));
  if (dataRows.length > csvImportLimits.maxRows) {
    headerErrors.push(t("import.tooManyRows", { max: csvImportLimits.maxRows }));
  }

  for (const [index, dataRow] of dataRows.entries()) {
    if (dataRow.length !== headers.length) {
      headerErrors.push(t("import.columnMismatch", { row: index + 2 + skippedRows, count: dataRow.length, expected: headers.length }));
    }
  }

  return {
    ok: headerErrors.length === 0,
    headers,
    rows: dataRows,
    rowCount: dataRows.length,
    errors: headerErrors,
    skippedRows,
  };
}

export function validateCsvText(text: string): CsvValidationResult {
  return validateCsvBytes(new TextEncoder().encode(text));
}

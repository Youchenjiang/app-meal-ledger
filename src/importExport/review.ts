import { cleanExportColumns } from "../manualLedger/export";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { unclearCategoryReason } from "./aliases";
import type { CsvValidationResult } from "./csv";
import { FALLBACK_EXPENSE_CATEGORY, FALLBACK_INCOME_CATEGORY, guessCategory } from "../ai/localParse";
import { detectImportDuplicates, type ImportDuplicate } from "./duplicates";
import { mapImportHeaders, mapImportRow } from "./mapping";
import { moreColumnsOf, settleOtherSheet } from "./otherSheets";
import { linkedIdsOf, refundTargets, relinkRefund } from "./refundLinks";
import { importKindOf, validateImportRows, type ImportAccount, type ImportRowValidation, type NormalizedImportRow } from "./rowValidation";

export type ImportFile = {
  /** Unique per chosen file, so importing the same file twice is two imports. */
  id: string;
  name: string;
  rows: NormalizedImportRow[];
  /** The narrower category beside each row's own, or "". */
  subcategories: string[];
  /** Lines above the names of the columns, so a row is called what the file calls it. */
  skippedRows: number;
  /** The id each row had where it was exported, or "" for a sheet that has none. */
  sourceIds: string[];
  /** Columns nothing reads, leaving out the ones only our own export writes. */
  unusedHeaders: string[];
  /** The ledger as it was when the file was chosen: a row must not count as a duplicate of itself once it is in. */
  recordsBefore: LocalLedgerRecord[];
};

export type ImportItem = ImportRowValidation & {
  importId: string;
  sourceId: string;
  /** Ready goes in with the button; the other two wait for a decision. */
  group: "ready" | "duplicate" | "problem";
  duplicates: ImportDuplicate[];
  /** The refund names an expense that is neither in the file nor in the ledger. */
  lostRefundLink: boolean;
};

/** What the user answered about the file. */
export type ImportChoices = Readonly<{
  categories?: Readonly<Record<string, string>>;
  kind?: "expense" | "income";
  /** For the rows that name none. */
  account?: string;
}>;

export type ImportReview = {
  items: ImportItem[];
  missingAccounts: Array<{ name: string; currency: string; count: number }>;
  /** Rows that could be spending or income, asked about once for the whole file. */
  unknownKinds: number;
  /** Rows that do not say which account they belong to. */
  unknownAccounts: number;
  unclearCategories: Array<{ label: string; count: number; reason: string }>;
};

const exportOnly = new Set<string>(cleanExportColumns);
const categoryKinds = new Set(["expense", "income", "refund"]);

export function readImportFile(name: string, id: string, csv: CsvValidationResult, recordsBefore: LocalLedgerRecord[]): ImportFile {
  const mapping = mapImportHeaders(csv.headers);
  const used = new Set(Object.values(mapping.mapping));
  // Our own export says everything in its own columns.
  const more = csv.headers.includes("record_state") ? {} : moreColumnsOf(csv.headers);
  for (const column of Object.values(more)) used.add(csv.headers[column]);
  const sheet = settleOtherSheet(csv.rows.map((row) => mapImportRow(csv.headers, row, mapping)), csv.rows, more);
  const idColumn = csv.headers.findIndex((header) => header.trim().toLocaleLowerCase() === "id");
  return {
    id,
    name,
    ...sheet,
    skippedRows: csv.skippedRows,
    sourceIds: csv.rows.map((row) => row[idColumn]?.trim() ?? ""),
    unusedHeaders: csv.headers.filter((header) => !used.has(header) && !exportOnly.has(header.toLocaleLowerCase())),
    recordsBefore,
  };
}

function tally<Entry extends { count: number }>(entries: Map<string, Entry>, key: string, create: () => Entry): void {
  const entry = entries.get(key) ?? create();
  entry.count += 1;
  entries.set(key, entry);
}

/**
 * Validates the rows and looks for duplicates. A file with refunds is checked
 * twice: the first pass finds what each linked expense is called here, and the
 * second reads the refunds with those ids.
 */
function checkRows(file: ImportFile, rows: NormalizedImportRow[], accounts: ImportAccount[]) {
  const check = (input: NormalizedImportRow[]) => {
    const validated = validateImportRows(input, accounts);
    return { validated, duplicates: detectImportDuplicates(validated, file.recordsBefore, file.sourceIds) };
  };
  const first = check(rows);
  const lostLinks = new Set<number>();
  if (!first.validated.some(({ normalized }) => normalized.kind === "refund" && linkedIdsOf(normalized).length > 0)) {
    return { ...first, lostLinks };
  }

  const targets = refundTargets(file.id, first.validated, file.sourceIds, first.duplicates, file.recordsBefore);
  const relinked = rows.map((row, index) => {
    if (first.validated[index].normalized.kind !== "refund") return row;
    const result = relinkRefund(row, targets);
    if (result.lost) lostLinks.add(first.validated[index].rowNumber);
    return result.row;
  });
  return { ...check(relinked), lostLinks };
}

/** The narrower name wins where the user has it (飲食 > 早餐); a row with none is read by its words. */
function categoryFor(row: NormalizedImportRow, kind: string | undefined, narrower: string, known: ReadonlySet<string>): string | undefined {
  const written = row.category?.trim() ?? "";
  if (narrower && (known.has(narrower) || !written)) return narrower;
  if (written || !kind) return undefined;
  if (kind === "income") return FALLBACK_INCOME_CATEGORY;
  if (kind !== "expense") return undefined;
  return guessCategory(row.item_name || row.notes || "", row.merchant ?? "", { categories: [...known] }) || FALLBACK_EXPENSE_CATEGORY;
}

/**
 * Sorts a file into what can go in and what needs a decision. It is derived from
 * the rows every time, so creating a missing account or settling a category
 * moves all the rows that were waiting for it at once.
 */
export function reviewImport(
  file: ImportFile,
  accounts: ImportAccount[],
  knownCategories: readonly string[],
  choices: ImportChoices = {},
): ImportReview {
  const accountNames = new Set(accounts.map((account) => account.name));
  const known = new Set(knownCategories);
  const missingAccounts = new Map<string, { name: string; currency: string; count: number }>();
  const unclearCategories = new Map<string, { label: string; count: number; reason: string }>();
  const unclearRows = new Set<number>();

  const settled = file.rows.map((row, index) => {
    const kind = importKindOf(row) || choices.kind;
    const account = row.account || choices.account;
    const category = choices.categories?.[row.category?.trim() ?? ""] ?? categoryFor(row, kind, file.subcategories[index], known);
    // An income has to come from somewhere, and other apps call that by any name.
    const source = kind === "income" ? row.source || row.merchant || row.item_name || category : row.source;
    return { ...row, ...(kind ? { kind } : {}), ...(account ? { account } : {}), ...(category ? { category } : {}), ...(source ? { source } : {}) };
  });
  const { validated, duplicates, lostLinks } = checkRows(file, settled, accounts);

  for (const [index, { rowNumber, normalized }] of validated.entries()) {
    const named = [
      [normalized.account, normalized.currency],
      [normalized.target_account, normalized.target_currency],
      [normalized.fee_account, normalized.fee_currency],
    ];
    for (const [name, currency] of named) {
      if (name && !accountNames.has(name)) tally(missingAccounts, name, () => ({ name, currency: currency || "TWD", count: 0 }));
    }

    if (!categoryKinds.has(normalized.kind ?? "")) continue;
    const label = normalized.category ?? "";
    // A label like 登山 or AI is only unclear to someone who has no such category.
    const reason = known.has(label) ? null : unclearCategoryReason(label);
    if (!reason) continue;
    unclearRows.add(rowNumber);
    const written = file.rows[index].category?.trim() ?? "";
    tally(unclearCategories, written, () => ({ label: written, count: 0, reason }));
  }

  return {
    items: validated.map((row) => {
      const rowDuplicates = duplicates.get(row.rowNumber) ?? [];
      const blocked = !row.ok || unclearRows.has(row.rowNumber);
      const waiting = rowDuplicates.length > 0 ? "duplicate" : "ready";
      return {
        ...row,
        importId: `${file.id}-${row.rowNumber}`,
        sourceId: file.sourceIds[row.rowNumber - 2] ?? "",
        duplicates: rowDuplicates,
        lostRefundLink: lostLinks.has(row.rowNumber),
        group: blocked ? "problem" : waiting,
      };
    }),
    unknownKinds: validated.filter(({ normalized }) => !normalized.kind).length,
    unknownAccounts: file.rows.filter((row) => !row.account).length,
    missingAccounts: [...missingAccounts.values()],
    unclearCategories: [...unclearCategories.values()],
  };
}

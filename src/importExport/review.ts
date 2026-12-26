import { cleanExportColumns } from "../manualLedger/export";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { unclearCategoryReason } from "./aliases";
import type { CsvValidationResult } from "./csv";
import { detectImportDuplicates, type ImportDuplicate } from "./duplicates";
import { mapImportHeaders, mapImportRow } from "./mapping";
import { importKindOf, validateImportRows, type ImportAccount, type ImportRowValidation, type NormalizedImportRow } from "./rowValidation";

export type ImportFile = {
  /** Unique per chosen file, so importing the same file twice is two imports. */
  id: string;
  name: string;
  rows: NormalizedImportRow[];
  /** Columns nothing reads, leaving out the ones only our own export writes. */
  unusedHeaders: string[];
  /** The ledger as it was when the file was chosen: a row must not count as a duplicate of itself once it is in. */
  recordsBefore: LocalLedgerRecord[];
};

export type ImportItem = ImportRowValidation & {
  importId: string;
  /** Ready goes in with the button; the other two wait for a decision. */
  group: "ready" | "duplicate" | "problem";
  duplicates: ImportDuplicate[];
};

/** What the user answered about the file. */
export type ImportChoices = Readonly<{
  categories?: Readonly<Record<string, string>>;
  kind?: "expense" | "income";
}>;

export type ImportReview = {
  items: ImportItem[];
  missingAccounts: Array<{ name: string; currency: string; count: number }>;
  /** Rows that could be spending or income, asked about once for the whole file. */
  unknownKinds: number;
  unclearCategories: Array<{ label: string; count: number; reason: string }>;
};

const exportOnly = new Set<string>(cleanExportColumns);
const categoryKinds = new Set(["expense", "income", "refund"]);

export function readImportFile(name: string, id: string, csv: CsvValidationResult, recordsBefore: LocalLedgerRecord[]): ImportFile {
  const mapping = mapImportHeaders(csv.headers);
  const used = new Set(Object.values(mapping.mapping));
  return {
    id,
    name,
    rows: csv.rows.map((row) => mapImportRow(csv.headers, row, mapping)),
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

  const settled = file.rows.map((row) => {
    const kind = importKindOf(row) || choices.kind;
    const category = choices.categories?.[row.category?.trim() ?? ""];
    return { ...row, ...(kind ? { kind } : {}), ...(category ? { category } : {}) };
  });
  const validated = validateImportRows(settled, accounts);
  const duplicates = detectImportDuplicates(validated, file.recordsBefore);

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
      return { ...row, importId: `${file.id}-${row.rowNumber}`, duplicates: rowDuplicates, group: blocked ? "problem" : waiting };
    }),
    unknownKinds: validated.filter(({ normalized }) => !normalized.kind).length,
    missingAccounts: [...missingAccounts.values()],
    unclearCategories: [...unclearCategories.values()],
  };
}

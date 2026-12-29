import { importKindOf, type NormalizedImportRow } from "./rowValidation";

// A ledger kept in another app comes out with that app's own habits: money out
// and money in side by side, minus signs, a price written NT$1,200, an income
// that only names where it arrived. This puts such rows the way our own sheet
// writes them, and leaves a row that is already written that way as it is.

/** Columns our own sheet has no field for. */
const MORE_COLUMNS = {
  out: ["支出", "支出金額", "提出", "提款", "提領", "借方", "轉出金額", "withdrawal", "debit", "outflow"],
  in: ["收入", "收入金額", "存入", "存款", "貸方", "轉入金額", "deposit", "credit", "inflow"],
  sub: ["子分類", "子類別", "次分類", "次類別", "小類", "細項", "subcategory", "sub_category"],
} as const;

type MoreColumn = keyof typeof MORE_COLUMNS;

export type MoreColumns = Partial<Record<MoreColumn, number>>;

/** Where the sheet keeps what our own has no column for. */
export function moreColumnsOf(headers: readonly string[]): MoreColumns {
  const found: MoreColumns = {};
  for (const [index, header] of headers.entries()) {
    const name = header.trim().toLocaleLowerCase().replace(/\s+/gu, "_");
    const column = (Object.keys(MORE_COLUMNS) as MoreColumn[]).find((key) => (MORE_COLUMNS[key] as readonly string[]).includes(name));
    if (column && found[column] === undefined) found[column] = index;
  }
  return found;
}

/** The number in NT$1,200, 180 元 or －80, or the text itself when it is none. */
export function plainAmount(written: string): string {
  const text = written.normalize("NFKC").trim();
  const cleaned = text.replace(/NT\$|TWD|[$元圓,\s]/giu, "").replace(/^\+/u, "").replace(/^\((.+)\)$/u, "-$1").replace(/[−–—]/gu, "-");
  return /^-?\d+(?:\.\d+)?$/u.test(cleaned) ? cleaned.replace(/\.0+$/u, "") : text;
}

function isMoney(amount: string): boolean {
  return Number(amount) !== 0 && Number.isFinite(Number(amount));
}

function withAmount(row: NormalizedImportRow, cells: readonly string[], columns: MoreColumns): NormalizedImportRow {
  const cell = (column: MoreColumn) => plainAmount(cells[columns[column] ?? -1] ?? "");
  const [out, back] = [cell("out"), cell("in")];
  const others = Object.fromEntries((["target_amount", "fee_amount"] as const).flatMap((field) => row[field] ? [[field, plainAmount(row[field] ?? "")]] : []));
  if (row.amount) return { ...row, ...others, amount: plainAmount(row.amount) };
  // A row with both, or with neither, does not say which way its money went.
  if (isMoney(out) === isMoney(back)) return row;
  const amount = isMoney(out) ? out : back;
  return { ...row, amount: amount.replace(/^-/u, ""), kind: row.kind || (isMoney(out) ? "expense" : "income") };
}

/** Some apps name the account money came into as the one it moved to. */
function withAccount(row: NormalizedImportRow): NormalizedImportRow {
  if (row.account || !row.target_account) return row;
  return { ...row, account: row.target_account, target_account: "", kind: row.kind || "income" };
}

export type OtherSheet = { rows: NormalizedImportRow[]; subcategories: string[] };

export function settleOtherSheet(rows: readonly NormalizedImportRow[], cells: readonly (readonly string[])[], columns: MoreColumns): OtherSheet {
  const shaped = rows.map((row, index) => withAccount(withAmount(row, cells[index], columns)));
  // Only a sheet that writes spending with a minus sign says anything with a plain number.
  const signed = shaped.some((row) => !row.kind && row.amount?.startsWith("-"));
  return {
    rows: shaped.map((row) => {
      const minus = row.amount?.startsWith("-") ?? false;
      if (!row.amount || importKindOf(row) === "adjustment") return row;
      const bySign = minus ? "expense" : "income";
      const kind = row.kind || (signed && !row.target_account ? bySign : "");
      return { ...row, ...(kind ? { kind } : {}), ...(minus && kind !== "收入" && kind !== "income" ? { amount: row.amount.slice(1) } : {}) };
    }),
    subcategories: cells.map((row) => row[columns.sub ?? -1]?.trim() ?? ""),
  };
}

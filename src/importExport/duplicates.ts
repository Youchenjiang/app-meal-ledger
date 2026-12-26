import type { ManualRecordKind } from "../manualLedger/kinds";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { recordsByExportedId } from "./refundLinks";
import type { NormalizedImportRow } from "./rowValidation";

export type ImportDuplicate = {
  /**
   * "transfer-fee": the row is the fee a transfer in the same file already carries.
   * "edited-record": the row is an older copy of an entry that was changed since.
   */
  candidateType: "existing-record" | "edited-record" | "batch-row" | "transfer-fee";
  candidateId: string;
  candidateRowNumber?: number;
  reason: string;
};

function value(value: string | undefined): string {
  return value?.trim().toLocaleLowerCase() ?? "";
}

function amount(valueToCompare: string | undefined): string {
  const normalized = value(valueToCompare).replace(/,/g, "");
  const numberValue = Number(normalized);
  return Number.isFinite(numberValue) ? String(numberValue) : normalized;
}

function same(...values: Array<[string | undefined, string | undefined]>): boolean {
  return values.every(([left, right]) => value(left) === value(right));
}

function sameAmount(...values: Array<[string | undefined, string | undefined]>): boolean {
  return values.every(([left, right]) => amount(left) === amount(right));
}

function anySame(values: Array<[string | undefined, string | undefined]>): boolean {
  return values.some(([left, right]) => Boolean(value(left)) && value(left) === value(right));
}

function kindOf(row: NormalizedImportRow): ManualRecordKind | "" {
  return (row.kind?.trim() ?? "") as ManualRecordKind | "";
}

type RecordMatcher = (row: NormalizedImportRow, record: LocalLedgerRecord) => string | null;

const recordMatchers: Partial<Record<ManualRecordKind, RecordMatcher>> = {
  expense: (row, record) => anySame([
    [row.merchant, record.counterparty],
    [row.item_name, record.itemName],
  ]) ? "same date, account, amount, and merchant/item" : null,
  income: (row, record) => anySame([[row.source, record.counterparty]]) ? "same date, account, amount, and source" : null,
  "fund-addition": (row, record) => anySame([[row.source, record.counterparty]]) ? "same date, account, amount, and source" : null,
  transfer: (row, record) => {
    const sameTransfer = same([row.target_account, record.transferAccountName], [row.target_currency, record.destinationCurrency])
      && sameAmount([row.target_amount || row.amount, record.destinationAmount || record.amount]);
    return sameTransfer ? "same source, target, date, and transfer amounts" : null;
  },
  refund: (row, record) => {
    const rowLinkedIds = row.refund_linked_record_ids || row.refund_linked_record_id;
    const recordLinkedIds = record.refundLinkedRecordIds?.join("|") || record.refundLinkedRecordId;
    const sameRefund = anySame([[row.merchant, record.counterparty]])
      && same([row.refund_subtype, record.refundSubtype], [rowLinkedIds, recordLinkedIds]);
    return sameRefund ? "same date, account, amount, source, and refund details" : null;
  },
  adjustment: (row, record) => same([row.reason, record.reason]) ? "same date, account, amount, and reason" : null,
  "unresolved-expense": (row, record) => {
    const sameTime = same([row.time_precision, record.timePrecision], [row.period_start, record.periodStart], [row.period_end, record.periodEnd])
      || (value(row.time_precision) === "day" && value(row.date) === value(record.localDate));
    return sameTime ? "same unresolved-expense time, account, and amount" : null;
  },
};

function matchesRecord(row: NormalizedImportRow, record: LocalLedgerRecord): string | null {
  if (record.recordState !== "active" || kindOf(row) !== record.kind) {
    return null;
  }

  const base = same([row.date, record.localDate], [row.account, record.accountName], [row.currency, record.currency])
    && sameAmount([row.amount, record.amount]);
  if (!base) {
    return null;
  }

  return recordMatchers[record.kind]?.(row, record) ?? null;
}

/** What every duplicate shares, so a long file is compared bucket by bucket. */
function bucketKey(...parts: Array<string | undefined>): string {
  const [amountPart, ...rest] = parts;
  return JSON.stringify([amount(amountPart), ...rest.map(value)]);
}

function bucketed<Item>(items: Item[], keyOf: (item: Item) => string): Map<string, Item[]> {
  const buckets = new Map<string, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  return buckets;
}

type BatchRow = { rowNumber: number; normalized: NormalizedImportRow };

export function detectImportDuplicates(rows: BatchRow[], records: LocalLedgerRecord[], sourceIds: readonly string[] = []): Map<number, ImportDuplicate[]> {
  const duplicates = new Map<number, ImportDuplicate[]>();
  const rowKey = ({ normalized }: BatchRow) => bucketKey(normalized.amount, normalized.date, normalized.account, normalized.currency);
  const recordBuckets = bucketed(records, (record) => bucketKey(record.amount, record.localDate, record.accountName, record.currency));
  const rowBuckets = bucketed(rows, rowKey);
  const transferFees = bucketed(
    rows.filter(({ normalized }) => normalized.kind === "transfer" && normalized.fee_amount),
    ({ normalized }) => bucketKey(normalized.fee_amount, normalized.date, normalized.fee_account, normalized.fee_currency, normalized.fee_category),
  );

  const exported = recordsByExportedId(records);
  for (const [index, row] of rows.entries()) {
    const key = rowKey(row);
    const matches = [
      ...findExistingMatches(row.normalized, recordBuckets.get(key) ?? []),
      ...findSameExport(row.normalized, exported.get(sourceIds[index] ?? "")),
      ...findBatchMatches(row.normalized, (rowBuckets.get(key) ?? []).filter((other) => other.rowNumber < row.rowNumber)),
      ...findTransferFee(row.normalized, transferFees),
    ];

    if (matches.length > 0) {
      duplicates.set(row.rowNumber, matches);
    }
  }

  return duplicates;
}

// An exported transfer names its fee, and the fee is a record of its own in the
// same file. Importing the transfer writes the fee, so the second row would
// charge it twice.
function findTransferFee(normalized: NormalizedImportRow, transferFees: Map<string, BatchRow[]>): ImportDuplicate[] {
  if (normalized.kind !== "expense") return [];
  const key = bucketKey(normalized.amount, normalized.date, normalized.account, normalized.currency, normalized.category);
  return (transferFees.get(key) ?? []).map(({ rowNumber }) => ({
    candidateType: "transfer-fee",
    candidateId: `batch-${rowNumber}`,
    candidateRowNumber: rowNumber,
    reason: "fee already carried by a transfer row",
  }));
}

// An entry changed after the export no longer looks the same, but its id still
// says that the file holds an older copy of it.
function findSameExport(normalized: NormalizedImportRow, record: LocalLedgerRecord | undefined): ImportDuplicate[] {
  return record && record.kind === normalized.kind
    ? [{ candidateType: "edited-record", candidateId: record.id, reason: "same exported record" }]
    : [];
}

function findExistingMatches(normalized: NormalizedImportRow, records: LocalLedgerRecord[]): ImportDuplicate[] {
  return records.flatMap((record) => {
    const reason = matchesRecord(normalized, record);
    return reason ? [{ candidateType: "existing-record", candidateId: record.id, reason }] : [];
  });
}

function findBatchMatches(normalized: NormalizedImportRow, previousRows: BatchRow[]): ImportDuplicate[] {
  return previousRows.flatMap((previous) => {
    const candidateId = `batch-${previous.rowNumber}`;
    const reason = matchesRecord(normalized, importedRowAsRecord(previous.normalized, candidateId));
    return reason ? [{ candidateType: "batch-row", candidateId, candidateRowNumber: previous.rowNumber, reason }] : [];
  });
}

function importedRowAsRecord(normalized: NormalizedImportRow, id: string): LocalLedgerRecord {
  const targetCurrency = normalized.target_currency ?? normalized.currency ?? "";
  const timePrecision = normalized.time_precision === "month" || normalized.time_precision === "period"
    ? normalized.time_precision
    : "day";
  return {
    id,
    recordState: "active",
    kind: kindOf(normalized),
    localDate: normalized.date ?? "",
    accountName: normalized.account ?? "",
    amount: normalized.amount ?? "",
    currency: normalized.currency ?? "",
    counterparty: normalized.merchant ?? normalized.source ?? "",
    counterpartyMissing: false,
    itemName: normalized.item_name ?? "",
    itemNameMissing: false,
    transferAccountName: normalized.target_account ?? "",
    destinationAmount: normalized.target_amount ?? normalized.amount ?? "",
    destinationCurrency: targetCurrency,
    refundSubtype: normalized.refund_subtype === "payback" ? "payback" : "refund",
    refundLinkedRecordId: normalized.refund_linked_record_id ?? "",
    timePrecision,
    periodStart: normalized.period_start ?? "",
    periodEnd: normalized.period_end ?? "",
    reason: normalized.reason ?? "",
  } as LocalLedgerRecord;
}

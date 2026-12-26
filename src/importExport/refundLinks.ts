import type { LocalLedgerRecord } from "../manualLedger/records";
import type { ImportDuplicate } from "./duplicates";
import type { NormalizedImportRow } from "./rowValidation";

type LinkedRow = { rowNumber: number; normalized: NormalizedImportRow };

// A numbered spreadsheet reuses 1, 2, 3 in every file, so only an id long
// enough to be generated says that two files mean the same entry.
const SHORTEST_GENERATED_ID = 16;

/** The active record each exported id stands for: the record itself, or the copy an earlier import made of it. */
export function recordsByExportedId(records: readonly LocalLedgerRecord[]): Map<string, LocalLedgerRecord> {
  const active = records.filter((record) => record.recordState === "active");
  const byId = (idOf: (record: LocalLedgerRecord) => string) => active
    .filter((record) => idOf(record).length >= SHORTEST_GENERATED_ID)
    .map((record) => [idOf(record), record] as const);
  // The record itself comes last, so it wins over a copy of it.
  return new Map([...byId((record) => record.importedFromId ?? ""), ...byId((record) => record.id)]);
}

export function linkedIdsOf(row: NormalizedImportRow): string[] {
  return (row.refund_linked_record_ids || row.refund_linked_record_id || "").split("|").map((id) => id.trim()).filter(Boolean);
}

/**
 * Maps the ids a file's refunds name to the ids those expenses have here. An
 * import writes new records, so the id in the file is not the id in the ledger.
 */
export function refundTargets(
  fileId: string,
  rows: readonly LinkedRow[],
  sourceIds: readonly string[],
  duplicates: ReadonlyMap<number, ImportDuplicate[]>,
  records: readonly LocalLedgerRecord[],
): Map<string, string> {
  const wanted = new Set(rows.filter(({ normalized }) => normalized.kind === "refund").flatMap(({ normalized }) => linkedIdsOf(normalized)));
  const targets = new Map<string, string>();
  if (wanted.size === 0) return targets;

  for (const [index, { rowNumber, normalized }] of rows.entries()) {
    const id = sourceIds[index];
    if (!id || !wanted.has(id) || normalized.kind !== "expense") continue;
    targets.set(id, idAfterImport(fileId, rowNumber, duplicates.get(rowNumber)?.[0]));
  }
  const exported = recordsByExportedId(records);
  for (const id of wanted) {
    const existing = exported.get(id);
    if (existing?.kind === "expense") targets.set(id, existing.id);
  }
  return targets;
}

function idAfterImport(fileId: string, rowNumber: number, duplicate: ImportDuplicate | undefined): string {
  if (duplicate?.candidateType === "existing-record" || duplicate?.candidateType === "edited-record") return duplicate.candidateId;
  const written = `record-${fileId}-${duplicate?.candidateRowNumber ?? rowNumber}`;
  return duplicate?.candidateType === "transfer-fee" ? `${written}-fee` : written;
}

/** Points a refund at the expenses found here and drops the ones that are not. */
export function relinkRefund(row: NormalizedImportRow, targets: ReadonlyMap<string, string>): { row: NormalizedImportRow; lost: boolean } {
  const ids = linkedIdsOf(row);
  const found = [...new Set(ids.flatMap((id) => targets.get(id) ?? []))];
  return {
    row: { ...row, refund_linked_record_id: found[0] ?? "", refund_linked_record_ids: found.join("|") },
    lost: ids.some((id) => !targets.has(id)),
  };
}

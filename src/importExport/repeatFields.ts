import type { LocalLedgerRecord } from "../manualLedger/records";
import { canRepeat, isRepeating, repeatsSameEntry } from "../manualLedger/repeats";
import type { NormalizedImportRow } from "./rowValidation";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The repeat an exported entry was carrying, so a new phone goes on with
 * the rent. Only a file that says the repeat was still running brings one, and
 * never a second one of the same entry. A day that went by since the export is
 * left out: the user is asked once instead of finding a year of entries written.
 */
export function repeatFromRow(row: NormalizedImportRow, record: LocalLedgerRecord, ledger: readonly LocalLedgerRecord[], today: string): Partial<LocalLedgerRecord> {
  const { recurrence_choice: choice, recurrence_status: status, recurrence_next: next = "" } = row;
  if (status !== "active" && status !== "paused") return {};
  if (choice !== "auto-record-next-cycle" && choice !== "prompt-next-cycle") return {};
  if (!canRepeat(record) || ledger.some((other) => isRepeating(other) && repeatsSameEntry(other, record))) return {};
  const day = Number(row.recurrence_day);
  return {
    recurrenceChoice: choice,
    recurrenceAmountMode: row.recurrence_amount_mode === "variable" ? "variable" : "fixed",
    recurrenceStatus: status,
    ...(Number.isInteger(day) && day >= 1 && day <= 31 ? { repeatDay: day } : {}),
    ...(row.recurrence_every === "week" || row.recurrence_every === "year" ? { repeatEvery: row.recurrence_every } : {}),
    ...(ISO_DATE.test(next) && next >= today ? { repeatNext: next } : {}),
  };
}

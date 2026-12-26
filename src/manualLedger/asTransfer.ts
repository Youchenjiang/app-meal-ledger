import type { TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import { refundedIds, type LocalLedgerRecord } from "./records";
import { draftAgain } from "./repeats";

/** The accounts an entry could have moved money to or from, had it been a transfer. Empty when it cannot become one. */
export function otherSides(record: LocalLedgerRecord, accounts: readonly LocalAccount[], records: readonly LocalLedgerRecord[]): LocalAccount[] {
  if (record.kind !== "expense" && record.kind !== "income") return [];
  // A fee belongs to its transfer, and an expense that got money back was one.
  if (!record.localDate || record.linkedRecordId) return [];
  if (!accounts.some(({ id, closedAt }) => id === record.accountId && !closedAt)) return [];
  if (records.some((other) => other.recordState === "active" && other.kind === "refund" && refundedIds(other).includes(record.id))) return [];
  return accounts.filter((account) => !account.closedAt && account.currency === record.currency && account.id !== record.accountId);
}

/** The same entry as money moved between the user's own accounts: spent means it left for the other one, received that it came from there. */
export function draftAsTransfer(record: LocalLedgerRecord, other: LocalAccount, id: string, records: readonly LocalLedgerRecord[], accounts: readonly LocalAccount[]): TransactionDraft {
  const same = draftAgain(record, id, record.localDate, records, accounts);
  const received = record.kind === "income";
  return {
    ...same,
    kind: "transfer",
    category: "",
    account: received ? other.name : same.account,
    transferAccount: received ? same.account : other.name,
    transferMode: "same-currency",
    destinationAmount: "",
    destinationCurrency: "",
    note: record.note,
    event: record.event,
    sourceLabel: record.sourceLabel,
  };
}

/** What a repeating entry hands to the one that takes its place. */
export function sameRepeat({ recurrenceChoice, recurrenceAmountMode, recurrenceStatus, repeatNext, repeatDay, repeatEvery, repeatOf }: LocalLedgerRecord): Partial<LocalLedgerRecord> {
  return { recurrenceChoice, recurrenceAmountMode, recurrenceStatus, repeatNext, repeatDay, repeatEvery, repeatOf };
}

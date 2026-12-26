import type { LocalAccount } from "./accounts";
import { calculateAccountBalances } from "./balances";
import { isOpeningBalance } from "./recordDisplay";
import type { LocalLedgerRecord } from "./records";

type Start = Pick<LocalLedgerRecord, "localDate" | "amount" | "startKnownOn">;
/** The day an entry is over: the end of the month or stretch when it has no day. */
const endOf = (record: LocalLedgerRecord) => record.localDate || record.periodEnd || record.periodStart;
const beginOf = (record: LocalLedgerRecord) => record.localDate || record.periodStart || record.periodEnd;

export type EarlierStart = { recordId: string; account: string; currency: string; from: Start; to: Start };

/**
 * An account that says "12,000 on the 26th" has already lost what was spent
 * before that day. When an import brings those older entries, the start moves
 * to before them, so they are not taken off a second time. The day the user's
 * figure was true stays with the start, because months can come in any order.
 */
export function earlierStarts(importIds: readonly string[], accounts: readonly LocalAccount[], records: readonly LocalLedgerRecord[]): EarlierStart[] {
  const imported = new Set(importIds.flatMap((id) => [`record-${id}`, `record-${id}-fee`]));
  return accounts.flatMap((account): EarlierStart[] => {
    const starts = records.filter((record) => record.accountId === account.id && record.recordState !== "voided" && isOpeningBalance(record));
    const [start] = starts;
    // A file that brings the start along has its own entries counted already.
    if (!start || starts.some(({ id }) => imported.has(id))) return [];
    const knownOn = start.startKnownOn ?? start.localDate;
    const older = records.filter((record) => imported.has(record.id) && record.recordState !== "voided" && endOf(record) !== "" && endOf(record) < knownOn
      && (record.accountId === account.id || record.transferAccountId === account.id));
    if (older.length === 0) return [];
    const [{ balance }] = calculateAccountBalances([account], older);
    const amount = Number((Number(start.amount) - balance).toFixed(2));
    // An account cannot start with less than nothing; that needs the user's eye.
    if (!(amount > 0)) return [];
    const localDate = older.reduce((first, record) => beginOf(record) < first ? beginOf(record) : first, start.localDate);
    return [{
      recordId: start.id,
      account: account.name,
      currency: account.currency,
      from: { localDate: start.localDate, amount: start.amount, startKnownOn: knownOn },
      to: { localDate, amount: amount.toString(), startKnownOn: knownOn },
    }];
  });
}

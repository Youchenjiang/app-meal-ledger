import { minorUnitsToMajorNumber, parseMinorUnits } from "./money";
import { refundedIds, type LocalLedgerRecord } from "./records";

export type RefundShare = { originalRecordId: string; amount: string; currency: string };

/**
 * What a refund gives back to each expense it names. The app only asks for the
 * total, so a payback for several is shared out by what each one cost, or
 * evenly when their currencies cannot be compared.
 */
export function refundShares(record: LocalLedgerRecord, records: readonly LocalLedgerRecord[]): RefundShare[] {
  const ids = record.kind === "refund" ? refundedIds(record) : [];
  if (ids.length === 0) return [];
  const total = parseMinorUnits(record.amount, record.currency);
  const count = BigInt(ids.length);
  // Every share has to be above zero.
  if (total === null || total < count) return [];

  const originals = ids.map((id) => records.find((candidate) => candidate.id === id));
  const comparable = new Set(originals.map((original) => original?.currency)).size === 1;
  const costs = originals.map((original) => {
    const cost = comparable && original ? parseMinorUnits(original.amount, original.currency) : null;
    return cost !== null && cost > 0n ? cost : 1n;
  });
  const totalCost = costs.reduce((sum, cost) => sum + cost, 0n);
  const shares = costs.map((cost) => 1n + ((total - count) * cost) / totalCost);
  const left = total - shares.reduce((sum, share) => sum + share, 0n);
  return ids.map((originalRecordId, index) => ({
    originalRecordId,
    amount: String(minorUnitsToMajorNumber(shares[index] + (BigInt(index) < left ? 1n : 0n), record.currency)),
    currency: record.currency,
  }));
}

/** What an expense cost, less what already came back in the same currency. */
export function leftToRefund(expense: LocalLedgerRecord, records: readonly LocalLedgerRecord[]): number {
  const cost = parseMinorUnits(expense.amount, expense.currency) ?? 0n;
  const returned = records
    .filter((record) => record.kind === "refund" && record.recordState !== "voided" && record.currency === expense.currency && refundedIds(record).includes(expense.id))
    .flatMap((record) => refundShares(record, records))
    .filter((share) => share.originalRecordId === expense.id)
    .reduce((sum, share) => sum + (parseMinorUnits(share.amount, share.currency) ?? 0n), 0n);
  return minorUnitsToMajorNumber(cost > returned ? cost - returned : 0n, expense.currency);
}

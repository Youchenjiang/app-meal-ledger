import { minorUnitsToMajorNumber, parseMinorUnits } from "../manualLedger/money";
import { refundedIds, type LocalLedgerRecord } from "../manualLedger/records";
import type { CloudReferenceMap } from "./contracts";

type Allocations = NonNullable<CloudReferenceMap["refundAllocations"]>;

/**
 * One payback can cover several expenses, and the cloud keeps an amount for
 * each. The app only asks for the total, so it is shared out by what each
 * expense cost, or evenly when their currencies cannot be compared.
 */
export function refundAllocations(record: LocalLedgerRecord, records: readonly LocalLedgerRecord[]): Allocations {
  const ids = record.kind === "refund" ? refundedIds(record) : [];
  if (ids.length < 2) return {};
  const total = parseMinorUnits(record.amount, record.currency);
  const count = BigInt(ids.length);
  // Every share has to be above zero.
  if (total === null || total < count) return {};

  const originals = ids.map((id) => records.find((candidate) => candidate.id === id));
  const comparable = new Set(originals.map((original) => original?.currency)).size === 1;
  const costs = originals.map((original) => {
    const cost = comparable && original ? parseMinorUnits(original.amount, original.currency) : null;
    return cost !== null && cost > 0n ? cost : 1n;
  });
  const totalCost = costs.reduce((sum, cost) => sum + cost, 0n);
  const shares = costs.map((cost) => 1n + ((total - count) * cost) / totalCost);
  const left = total - shares.reduce((sum, share) => sum + share, 0n);
  return {
    [record.id]: ids.map((originalRecordId, index) => ({
      originalRecordId,
      amount: String(minorUnitsToMajorNumber(shares[index] + (BigInt(index) < left ? 1n : 0n), record.currency)),
      currency: record.currency,
    })),
  };
}

import { minorUnitsToMajorNumber, parseMinorUnits } from "./money";
import type { LocalLedgerRecord } from "./records";

/**
 * The day an entry sits under. Statistical-period entries carry no single day,
 * so they use where their period starts, then the day they were written down.
 */
export function ledgerDateKey(record: LocalLedgerRecord): string {
  return record.localDate || record.periodStart || record.periodEnd || record.createdAt.slice(0, 10);
}

/** 1 for money spent, -1 for money that came back, 0 for everything else. */
export function spendingSign(kind: LocalLedgerRecord["kind"]): bigint {
  if (kind === "expense" || kind === "unresolved-expense") return 1n;
  return kind === "refund" ? -1n : 0n;
}

export function isMoneyIn(record: LocalLedgerRecord): boolean {
  return record.kind === "income" || record.kind === "refund" || record.kind === "fund-addition";
}

export type CurrencyTotal = { currency: string; amount: number };
export type FlowTotals = { spent: CurrencyTotal[]; income: CurrencyTotal[] };

/**
 * What went out and what came in, one total per currency. Same rules as the
 * account report: refunds lower spending, transfers and added funds are
 * neither, voided entries do not count, and currencies are never mixed.
 */
export function flowTotals(records: readonly LocalLedgerRecord[]): FlowTotals {
  const spent = new Map<string, bigint>();
  const income = new Map<string, bigint>();
  for (const record of records) {
    if (record.recordState === "voided") continue;
    const units = parseMinorUnits(record.amount, record.currency);
    if (units === null) continue;
    const sign = spendingSign(record.kind);
    if (sign !== 0n) spent.set(record.currency, (spent.get(record.currency) ?? 0n) + sign * units);
    else if (record.kind === "income") income.set(record.currency, (income.get(record.currency) ?? 0n) + units);
  }
  const totals = (byCurrency: Map<string, bigint>) => [...byCurrency]
    .map(([currency, units]) => ({ currency, amount: minorUnitsToMajorNumber(units, currency) }));
  return { spent: totals(spent), income: totals(income) };
}

export type LedgerGroup = { key: string; records: LocalLedgerRecord[] };

function groupBy(records: readonly LocalLedgerRecord[], keyOf: (record: LocalLedgerRecord) => string): LedgerGroup[] {
  const groups = new Map<string, LocalLedgerRecord[]>();
  for (const record of records) {
    const key = keyOf(record);
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  return [...groups].map(([key, grouped]) => ({ key, records: grouped }));
}

/** Days in the order the records arrive in, so the caller's sort decides. */
export function groupByDay(records: readonly LocalLedgerRecord[]): LedgerGroup[] {
  return groupBy(records, ledgerDateKey);
}

export function groupByMonth(records: readonly LocalLedgerRecord[]): LedgerGroup[] {
  return groupBy(records, (record) => ledgerDateKey(record).slice(0, 7));
}

import { minorUnitsToMajorNumber, parseMinorUnits } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { spendingSign } from "../manualLedger/ledgerGroups";
import { shiftMonth } from "../appShell/dates";

export type CategorySpending = { category: string; amount: number; share: number };

export type SpendingSummary = {
  currency: string;
  today: { spent: number; count: number };
  month: { spent: number; income: number; count: number };
  // This month's spending, largest first. Categories whose refunds outweigh
  // their expenses are left out, because a negative bar says nothing.
  categories: CategorySpending[];
};

// The month an entry belongs to. Statistical-period entries carry no single
// day, so they count in the month they start.
function dateOf(record: LocalLedgerRecord): string {
  return record.localDate || record.periodStart || record.periodEnd;
}

/** A ledger that starts later in a month than this says too little about it. */
const STARTED_BY_DAY = "07";

/**
 * What the month before had cost, to set beside a month: up to the same day
 * while the month is still running, and all of it once the month is over.
 * Null when that month was not written down from its start.
 */
export function spentMonthBefore(records: readonly LocalLedgerRecord[], today: string, month: string, currency: string): number | null {
  const before = shiftMonth(month, -1);
  // The 31st of a short month is its last day, which this covers as well.
  const until = month === today.slice(0, 7) ? `${before}-${today.slice(8, 10)}` : `${before}-31`;
  let spent = 0n;
  let started = false;
  for (const record of records) {
    const date = dateOf(record);
    const sign = spendingSign(record.kind);
    if (record.recordState === "voided" || record.currency !== currency || sign === 0n || !date) continue;
    if (date <= `${before}-${STARTED_BY_DAY}`) started = true;
    if (!date.startsWith(before) || date > until) continue;
    spent += sign * (parseMinorUnits(record.amount, currency) ?? 0n);
  }
  return started && spent > 0n ? minorUnitsToMajorNumber(spent, currency) : null;
}

/** What went out in each of these months, refunds taken off. */
export function spentInMonths(records: readonly LocalLedgerRecord[], currency: string, months: readonly string[]): number[] {
  const spent = new Map(months.map((month) => [month, 0n]));
  for (const record of records) {
    const month = dateOf(record).slice(0, 7);
    const sum = spent.get(month);
    if (sum === undefined || record.recordState === "voided" || record.currency !== currency) continue;
    spent.set(month, sum + spendingSign(record.kind) * (parseMinorUnits(record.amount, currency) ?? 0n));
  }
  return months.map((month) => minorUnitsToMajorNumber(spent.get(month) ?? 0n, currency));
}

/**
 * What went out today and in one month (the current one unless told otherwise), per currency, with the busiest currency
 * first. It follows the account report: refunds lower spending, transfers and
 * opening balances are neither spending nor income, and voided entries do not
 * count. Currencies are never added together.
 */
export function summarizeSpending(records: readonly LocalLedgerRecord[], today: string, uncategorized: string, month = today.slice(0, 7)): SpendingSummary[] {
  type Totals = { todaySpent: bigint; todayCount: number; spent: bigint; income: bigint; count: number; categories: Map<string, bigint> };
  const byCurrency = new Map<string, Totals>();

  for (const record of records) {
    const date = dateOf(record);
    const sign = spendingSign(record.kind);
    if (record.recordState === "voided" || !date.startsWith(month) || (sign === 0n && record.kind !== "income")) continue;
    const units = parseMinorUnits(record.amount, record.currency);
    if (units === null) continue;
    const totals = byCurrency.get(record.currency)
      ?? { todaySpent: 0n, todayCount: 0, spent: 0n, income: 0n, count: 0, categories: new Map<string, bigint>() };
    byCurrency.set(record.currency, totals);
    totals.count += 1;
    if (sign === 0n) {
      totals.income += units;
      continue;
    }
    totals.spent += sign * units;
    const category = record.category.trim() || uncategorized;
    totals.categories.set(category, (totals.categories.get(category) ?? 0n) + sign * units);
    if (date === today) {
      totals.todaySpent += sign * units;
      totals.todayCount += 1;
    }
  }

  return [...byCurrency]
    .sort(([, a], [, b]) => b.count - a.count)
    .map(([currency, totals]) => {
      const major = (units: bigint) => minorUnitsToMajorNumber(units, currency);
      const positive = [...totals.categories].filter(([, units]) => units > 0n).sort(([, a], [, b]) => Number(b - a));
      const whole = positive.reduce((sum, [, units]) => sum + units, 0n);
      return {
        currency,
        today: { spent: major(totals.todaySpent), count: totals.todayCount },
        month: { spent: major(totals.spent), income: major(totals.income), count: totals.count },
        categories: positive.map(([category, units]) => ({ category, amount: major(units), share: Number(units) / Number(whole) })),
      };
    });
}

import { minorUnitsToMajorNumber, parseMinorUnits } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { isRepeating, nextRepeatDate, repeatAfter } from "../manualLedger/repeats";

/** What someone means to spend in a month, in one currency. */
export type MonthlyBudget = { amount: string; currency: string };

const KEY = "mealledger.settings.monthly-budget";

/** The typed amount as it is kept, or null when it is no amount to plan with. */
export function budgetFrom(typed: string, currency: string): MonthlyBudget | null {
  const units = parseMinorUnits(typed, currency);
  return units !== null && units > 0n ? { amount: String(minorUnitsToMajorNumber(units, currency)), currency } : null;
}

export function readBudget(): MonthlyBudget | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<MonthlyBudget> | null;
    return typeof stored?.amount === "string" && typeof stored.currency === "string" ? budgetFrom(stored.amount, stored.currency) : null;
  } catch {
    return null;
  }
}

/** Returns false when the device would not keep it. */
export function writeBudget(budget: MonthlyBudget | null): boolean {
  try {
    if (budget) window.localStorage.setItem(KEY, JSON.stringify(budget));
    else window.localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export type BudgetLeft = {
  /** Below zero once more was spent than planned. */
  left: number;
  /** Days still to come this month, with today among them. */
  days: number;
  /** What is left for each of those days once the monthly bills are paid, rounded down. */
  perDay: number;
  /** How far the bills still to come go past what is left, or 0 when they fit or the budget is already gone. */
  short: number;
  /** How much of the budget is spent, from 0 to 1. */
  used: number;
};

/** Repeating spending that is due before this month ends and is not written down yet, by its latest amount. */
export function billsToCome(records: readonly LocalLedgerRecord[], currency: string, today: string): number {
  const month = today.slice(0, 7);
  let units = 0n;
  for (const record of records) {
    if (record.kind !== "expense" || record.currency !== currency || !isRepeating(record) || record.recurrenceStatus !== "active") continue;
    // A weekly one can fall due several times before the month ends.
    for (let date = nextRepeatDate(record, today); date.startsWith(month); date = repeatAfter(record, date)) units += parseMinorUnits(record.amount, currency) ?? 0n;
  }
  return minorUnitsToMajorNumber(units, currency);
}

export function budgetLeft(budget: MonthlyBudget, spent: number, today: string, toCome = 0): BudgetLeft {
  const { amount, currency } = budget;
  const planned = parseMinorUnits(amount, currency) ?? 0n;
  const gone = parseMinorUnits(String(spent), currency) ?? 0n;
  const left = planned - gone;
  const free = left - (parseMinorUnits(String(toCome), currency) ?? 0n);
  const [year, month, day] = today.split("-").map(Number);
  const days = new Date(year, month, 0).getDate() - day + 1;
  return {
    left: minorUnitsToMajorNumber(left, currency),
    days,
    perDay: free > 0n ? minorUnitsToMajorNumber(free / BigInt(days), currency) : 0,
    short: left >= 0n && free < 0n ? minorUnitsToMajorNumber(-free, currency) : 0,
    // More money came back than went out: nothing of the budget is used.
    used: Math.min(1, Math.max(0, Number(gone) / Number(planned))),
  };
}

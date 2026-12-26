import { localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { budgetLeft, readBudget } from "./budget";
import { summarizeSpending } from "./spending";

/** What an entry leaves of the month's budget, said where it was just saved. Nothing without a budget. */
export function BudgetNote({ records }: Readonly<{ records: readonly LocalLedgerRecord[] }>) {
  const { t } = useI18n();
  const budget = readBudget();
  if (!budget) return null;
  const today = localToday();
  const spent = summarizeSpending(records, today, "").find(({ currency }) => currency === budget.currency)?.month.spent ?? 0;
  const { left } = budgetLeft(budget, spent, today);
  return <small className={`budget-note${left < 0 ? " over" : ""}`}>{t(left < 0 ? "budget.noteOver" : "budget.noteLeft", { amount: formatAccountBalance(Math.abs(left), budget.currency) })}</small>;
}

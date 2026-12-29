import { localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { billsToCome, budgetLeft, readBudget } from "./budget";
import { summarizeSpending } from "./spending";

/** What an entry leaves of the month's budget, said where it was just saved. Nothing without a budget. */
export function BudgetNote({ records }: Readonly<{ records: readonly LocalLedgerRecord[] }>) {
  const { t } = useI18n();
  const budget = readBudget();
  if (!budget) return null;
  const today = localToday();
  const spent = summarizeSpending(records, today, "").find(({ currency }) => currency === budget.currency)?.month.spent ?? 0;
  const coming = billsToCome(records, budget.currency, today);
  const { left, short } = budgetLeft(budget, spent, today, coming);
  const amounts = { amount: formatAccountBalance(Math.abs(left), budget.currency), coming: formatAccountBalance(coming, budget.currency) };
  const enough = short > 0 ? "budget.noteShort" : "budget.noteLeft";
  return <small className={`budget-note${left < 0 || short > 0 ? " over" : ""}`}>{t(left < 0 ? "budget.noteOver" : enough, amounts)}</small>;
}

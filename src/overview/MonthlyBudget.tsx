import { useState, type FormEvent } from "react";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import { budgetFrom, budgetLeft, readBudget, writeBudget, type MonthlyBudget as Budget } from "./budget";

/** Asks how much a month may cost. */
function BudgetForm({ budget, start, currency, lastMonth, onKeep, onClose }: Readonly<{
  budget: Budget | null;
  start: string;
  currency: string;
  lastMonth: number | null;
  /** Says whether it was kept. */
  onKeep: (budget: Budget | null) => boolean;
  onClose: () => void;
}>) {
  const { t } = useI18n();
  const [typed, setTyped] = useState(start);
  const [problem, setProblem] = useState("");
  const keep = (next: Budget | null) => {
    if (!onKeep(next)) setProblem(t("budget.notKept"));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const next = budgetFrom(typed, currency);
    if (next) keep(next);
    else setProblem(t("budget.notAnAmount"));
  };
  return (
    <form className="monthly-budget" onSubmit={save}>
      <div className="form-field">
        <label htmlFor="monthly-budget"><span>{t("budget.question")}</span></label>
        <input id="monthly-budget" type="text" inputMode="decimal" autoComplete="off" autoFocus value={typed} onChange={(event) => { setTyped(event.target.value); setProblem(""); }} />
      </div>
      {lastMonth === null ? null : <p className="field-help">{t("budget.lastMonth", { total: formatAccountBalance(lastMonth, currency) })}</p>}
      <p className="field-help">{t("budget.hint")}</p>
      {problem ? <p className="form-error" role="alert">{problem}</p> : null}
      <div className="monthly-budget-actions">
        <button className="primary-action" type="submit">{t("budget.save")}</button>
        <button className="quiet-action" type="button" onClick={onClose}>{t("budget.cancel")}</button>
        {budget ? <button className="quiet-action" type="button" onClick={() => keep(null)}>{t("budget.remove")}</button> : null}
      </div>
    </form>
  );
}

/** What monthly bills will still take, and whether the rest of the budget covers them. */
function BillsToCome({ coming, short, currency, shared }: Readonly<{
  coming: number;
  short: number;
  currency: string;
  /** Whether an amount for each day is shown, which the bills are taken from already. */
  shared: boolean;
}>) {
  const { t } = useI18n();
  const facts = { amount: formatAccountBalance(coming, currency), over: formatAccountBalance(short, currency) };
  if (short > 0) return <p className="field-help budget-short">{t("budget.comingOver", facts)}</p>;
  return <p className="field-help">{t(shared ? "budget.comingTaken" : "budget.coming", facts)}</p>;
}

/** What is left to spend this month, or the way to say how much that may be. */
export function MonthlyBudget({ currency, spentIn, comingIn, today, lastMonth }: Readonly<{
  /** The currency a new budget is set in. */
  currency: string;
  /** What this month has cost in one currency. */
  spentIn: (currency: string) => number;
  /** What monthly bills will still cost this month in one currency. */
  comingIn: (currency: string) => number;
  today: string;
  /** What the whole month before had cost, to go by, or null when that is unknown. */
  lastMonth: number | null;
}>) {
  const { t } = useI18n();
  const [budget, setBudget] = useState<Budget | null>(readBudget);
  const [editing, setEditing] = useState(false);

  const keep = (next: Budget | null): boolean => {
    if (!writeBudget(next)) return false;
    setBudget(next);
    setEditing(false);
    return true;
  };

  if (editing) {
    const plannedIn = budget?.currency ?? currency;
    return <BudgetForm budget={budget} start={budget?.amount ?? ""} currency={plannedIn} lastMonth={plannedIn === currency ? lastMonth : null} onKeep={keep} onClose={() => setEditing(false)} />;
  }

  if (!budget) return <button className="quiet-action monthly-budget-start" type="button" onClick={() => setEditing(true)}>{t("budget.set")}</button>;

  const coming = comingIn(budget.currency);
  const { left, days, perDay, short, used } = budgetLeft(budget, spentIn(budget.currency), today, coming);
  const over = left < 0;
  return (
    <div className={`monthly-budget${over ? " over" : ""}`}>
      <p className="monthly-budget-left">
        <span>{t(over ? "budget.over" : "budget.left")}</span>
        <strong>{formatAccountBalance(Math.abs(left), budget.currency)}</strong>
        <button className="quiet-action" type="button" aria-label={t("budget.changeAria")} onClick={() => setEditing(true)}>{t("budget.change")}</button>
      </p>
      <span className="monthly-budget-bar" aria-hidden="true"><i style={{ width: `${used * 100}%` }} /></span>
      <p className="field-help">
        {t("budget.of", { total: formatAccountBalance(Number(budget.amount), budget.currency) })}
        {perDay > 0 ? <> · {t(days === 1 ? "budget.lastDay" : "budget.perDay", { days, amount: formatAccountBalance(perDay, budget.currency) })}</> : null}
      </p>
      {coming > 0 ? <BillsToCome coming={coming} short={short} currency={budget.currency} shared={perDay > 0 && days > 1} /> : null}
    </div>
  );
}

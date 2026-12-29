import { useState, type FormEvent } from "react";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import { budgetFrom, budgetLeft, readBudget, writeBudget, type MonthlyBudget as Budget } from "./budget";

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
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const plannedIn = budget?.currency ?? currency;

  const keep = (next: Budget | null) => {
    if (!writeBudget(next)) {
      setProblem(t("budget.notKept"));
      return;
    }
    setBudget(next);
    setTyped(null);
    setProblem("");
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const next = budgetFrom(typed ?? "", plannedIn);
    if (next) keep(next);
    else setProblem(t("budget.notAnAmount"));
  };

  if (typed !== null) {
    return (
      <form className="monthly-budget" onSubmit={save}>
        <div className="form-field">
          <label htmlFor="monthly-budget"><span>{t("budget.question")}</span></label>
          <input id="monthly-budget" type="text" inputMode="decimal" autoComplete="off" autoFocus value={typed} onChange={(event) => { setTyped(event.target.value); setProblem(""); }} />
        </div>
        {lastMonth !== null && plannedIn === currency ? <p className="field-help">{t("budget.lastMonth", { total: formatAccountBalance(lastMonth, currency) })}</p> : null}
        <p className="field-help">{t("budget.hint")}</p>
        {problem ? <p className="form-error" role="alert">{problem}</p> : null}
        <div className="monthly-budget-actions">
          <button className="primary-action" type="submit">{t("budget.save")}</button>
          <button className="quiet-action" type="button" onClick={() => { setTyped(null); setProblem(""); }}>{t("budget.cancel")}</button>
          {budget ? <button className="quiet-action" type="button" onClick={() => keep(null)}>{t("budget.remove")}</button> : null}
        </div>
      </form>
    );
  }

  if (!budget) return <button className="quiet-action monthly-budget-start" type="button" onClick={() => setTyped("")}>{t("budget.set")}</button>;

  const coming = comingIn(budget.currency);
  const { left, days, perDay, short, used } = budgetLeft(budget, spentIn(budget.currency), today, coming);
  const over = left < 0;
  const still = { amount: formatAccountBalance(coming, budget.currency), over: formatAccountBalance(short, budget.currency) };
  const comingText = perDay > 0 && days > 1 ? "budget.comingTaken" : "budget.coming";
  return (
    <div className={`monthly-budget${over ? " over" : ""}`}>
      <p className="monthly-budget-left">
        <span>{t(over ? "budget.over" : "budget.left")}</span>
        <strong>{formatAccountBalance(Math.abs(left), budget.currency)}</strong>
        <button className="quiet-action" type="button" aria-label={t("budget.changeAria")} onClick={() => setTyped(budget.amount)}>{t("budget.change")}</button>
      </p>
      <span className="monthly-budget-bar" aria-hidden="true"><i style={{ width: `${used * 100}%` }} /></span>
      <p className="field-help">
        {t("budget.of", { total: formatAccountBalance(Number(budget.amount), budget.currency) })}
        {perDay > 0 ? <> · {t(days === 1 ? "budget.lastDay" : "budget.perDay", { days, amount: formatAccountBalance(perDay, budget.currency) })}</> : null}
      </p>
      {coming > 0 ? <p className={`field-help${short > 0 ? " budget-short" : ""}`}>{t(short > 0 ? "budget.comingOver" : comingText, still)}</p> : null}
    </div>
  );
}

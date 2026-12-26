import { useState } from "react";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import { minorUnitsToMajorNumber, parseMinorUnits } from "../manualLedger/money";
import type { AccountReport } from "../manualLedger/reports";

/**
 * "unresolved-expense" counts the gap as spending, "fund-addition" as what the
 * account started with, and "adjustment" only corrects the balance.
 */
export type BalanceFix = { kind: "unresolved-expense" | "fund-addition" | "adjustment"; amount: string };

type BalanceCheckProps = Readonly<{
  account: Pick<AccountReport, "name" | "currency" | "closingBalance" | "fundAdditionTotal">;
  /** Returns why the correction cannot be saved, or null once it is. */
  onFix: (fix: BalanceFix) => string | null;
}>;

/** Compares what the ledger says with the money that is really there. */
export function BalanceCheck({ account, onFix }: BalanceCheckProps) {
  const { t } = useI18n();
  const [actual, setActual] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { currency, closingBalance } = account;
  const counted = parseMinorUnits(actual, currency);
  const recorded = parseMinorUnits(String(closingBalance), currency);
  const gap = counted === null || recorded === null ? null : minorUnitsToMajorNumber(counted - recorded, currency);
  // An account opened on the fly never said what it started with.
  const noOpening = account.fundAdditionTotal === 0;
  const fix = (kind: BalanceFix["kind"], amount: number) => setProblem(onFix({ kind, amount: String(amount) }));

  return (
    <div className="balance-check">
      <p>{t("balance.recorded", { amount: formatAccountBalance(closingBalance, currency) })}</p>
      <div className="form-field">
        <label htmlFor="balance-actual"><span>{t("balance.actual")}</span></label>
        <input id="balance-actual" type="text" inputMode="decimal" autoComplete="off" autoFocus value={actual} onChange={(event) => { setActual(event.target.value); setProblem(null); }} />
      </div>
      {actual.trim() && gap === null ? <p className="field-help">{t("balance.notANumber")}</p> : null}
      {gap === 0 ? <p className="balance-gap">{t("balance.same")}</p> : null}
      {gap !== null && gap < 0 ? (
        <>
          <p className="balance-gap">{t("balance.less", { amount: formatAccountBalance(-gap, currency) })}</p>
          <button className="primary-action" type="button" onClick={() => fix("unresolved-expense", -gap)}>{t("balance.asSpending")}</button>
          <p className="field-help">{t("balance.asSpendingHint")}</p>
          <button className="secondary-action" type="button" onClick={() => fix("adjustment", gap)}>{t("balance.onlyBalance")}</button>
          <p className="field-help">{t("balance.onlyBalanceHint")}</p>
        </>
      ) : null}
      {gap !== null && gap > 0 ? (
        <>
          <p className="balance-gap">{t("balance.more", { amount: formatAccountBalance(gap, currency) })}</p>
          {noOpening ? (
            <>
              <button className="primary-action" type="button" onClick={() => fix("fund-addition", gap)}>{t("balance.asOpening")}</button>
              <p className="field-help">{t("balance.asOpeningHint")}</p>
            </>
          ) : null}
          <button className={noOpening ? "secondary-action" : "primary-action"} type="button" onClick={() => fix("adjustment", gap)}>{t("balance.onlyBalance")}</button>
          <p className="field-help">{t("balance.moreHint")}</p>
        </>
      ) : null}
      {problem ? <p className="form-error" role="alert">{problem}</p> : null}
    </div>
  );
}

import { useState } from "react";
import { useI18n } from "../i18n/react";
import type { BalanceMeaning } from "../manualLedger/balanceMeaning";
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
  meaning?: BalanceMeaning;
  /** Returns why the correction cannot be saved, or null once it is. */
  onFix: (fix: BalanceFix) => string | null;
}>;

/** What is asked and answered, by what the balance stands for. */
const WORDS = {
  money: { recorded: "balance.recorded", actual: "balance.actual", less: "balance.less", more: "balance.more" },
  owed: { recorded: "balance.owedRecorded", actual: "balance.owedActual", less: "balance.owesMore", more: "balance.owesLess" },
  unknown: { recorded: "balance.startUnknown", actual: "balance.now", less: "balance.less", more: "balance.more" },
} as const;

/** Compares what the ledger says with the money that is really there. */
export function BalanceCheck({ account, meaning = "money", onFix }: BalanceCheckProps) {
  const { t } = useI18n();
  const [actual, setActual] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const { currency, closingBalance } = account;
  const words = WORDS[meaning];
  // A card is asked for what is still to pay, which is a balance below zero.
  const sign = meaning === "owed" ? -1n : 1n;
  const typed = parseMinorUnits(actual, currency);
  const recorded = parseMinorUnits(String(closingBalance), currency);
  const gap = typed === null || recorded === null ? null : minorUnitsToMajorNumber(typed * sign - recorded, currency);
  // An account opened on the fly never said what it started with.
  const noOpening = account.fundAdditionTotal === 0 && meaning !== "owed";
  const fix = (kind: BalanceFix["kind"], amount: number) => setProblem(onFix({ kind, amount: String(amount) }));
  const filling = meaning === "unknown" && gap !== null && gap > 0;

  return (
    <div className="balance-check">
      <p>{t(words.recorded, { amount: formatAccountBalance(meaning === "owed" ? -closingBalance : closingBalance, currency) })}</p>
      <div className="form-field">
        <label htmlFor="balance-actual"><span>{t(words.actual)}</span></label>
        <input id="balance-actual" type="text" inputMode="decimal" autoComplete="off" autoFocus value={actual} onChange={(event) => { setActual(event.target.value); setProblem(null); }} />
      </div>
      {actual.trim() && gap === null ? <p className="field-help">{t("balance.notANumber")}</p> : null}
      {gap === 0 ? <p className="balance-gap">{t("balance.same")}</p> : null}
      {gap !== null && gap < 0 ? (
        <>
          <p className="balance-gap">{t(words.less, { amount: formatAccountBalance(-gap, currency) })}</p>
          <button className="primary-action" type="button" onClick={() => fix("unresolved-expense", -gap)}>{t("balance.asSpending")}</button>
          <p className="field-help">{t("balance.asSpendingHint")}</p>
          <button className="secondary-action" type="button" onClick={() => fix("adjustment", gap)}>{t("balance.onlyBalance")}</button>
          <p className="field-help">{t("balance.onlyBalanceHint")}</p>
        </>
      ) : null}
      {filling ? (
        <>
          <button className="primary-action" type="button" onClick={() => fix("fund-addition", gap)}>{t("balance.save")}</button>
          <p className="field-help">{t("balance.saveHint")}</p>
        </>
      ) : null}
      {gap !== null && gap > 0 && !filling ? <MoreThanRecorded gap={gap} currency={currency} noOpening={noOpening} meaning={meaning} onFix={fix} /> : null}
      {problem ? <p className="form-error" role="alert">{problem}</p> : null}
    </div>
  );
}

/** The money is more than the ledger says: the account started with it, or the balance was off. */
function MoreThanRecorded({ gap, currency, noOpening, meaning, onFix }: Readonly<{
  gap: number;
  currency: string;
  noOpening: boolean;
  meaning: BalanceMeaning;
  onFix: (kind: BalanceFix["kind"], amount: number) => void;
}>) {
  const { t } = useI18n();
  return (
    <>
      <p className="balance-gap">{t(WORDS[meaning].more, { amount: formatAccountBalance(gap, currency) })}</p>
      {noOpening ? (
        <>
          <button className="primary-action" type="button" onClick={() => onFix("fund-addition", gap)}>{t("balance.asOpening")}</button>
          <p className="field-help">{t("balance.asOpeningHint")}</p>
        </>
      ) : null}
      <button className={noOpening ? "secondary-action" : "primary-action"} type="button" onClick={() => onFix("adjustment", gap)}>{t("balance.onlyBalance")}</button>
      <p className="field-help">{t(meaning === "owed" ? "balance.onlyBalanceHint" : "balance.moreHint")}</p>
    </>
  );
}

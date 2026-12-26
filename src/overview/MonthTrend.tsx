import { monthsUntil } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAccountBalance } from "../manualLedger/balances";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { spentInMonths } from "./spending";

const MONTHS_SHOWN = 6;

/** What each of the last months cost, side by side. A month opens above when it is tapped. */
export function MonthTrend({ records, currency, thisMonth, firstMonth, month, onMonth }: Readonly<{
  records: readonly LocalLedgerRecord[];
  currency: string;
  thisMonth: string;
  /** The month of the oldest entry. */
  firstMonth: string;
  /** The month that is being looked at. */
  month: string;
  onMonth: (month: string) => void;
}>) {
  const { t, locale } = useI18n();
  const months = monthsUntil(thisMonth, MONTHS_SHOWN).filter((shown) => shown >= firstMonth);
  const spent = spentInMonths(records, currency, months);
  const most = Math.max(...spent);
  if (spent.filter((amount) => amount > 0).length < 2) return null;
  const short = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1, useGrouping: true });
  return (
    <section className="spending-block" aria-labelledby="spending-months">
      <h2 id="spending-months">{t("overview.lastMonths", { count: months.length })}</h2>
      <ul className="month-trend">
        {months.map((shown, index) => {
          const name = shown === thisMonth ? t("overview.thisMonth") : t("overview.monthShort", { month: Number(shown.slice(5)) });
          return (
            <li key={shown}>
              <button type="button" aria-pressed={shown === month} aria-label={t("overview.monthCost", { month: name, total: formatAccountBalance(spent[index], currency) })} onClick={() => onMonth(shown)}>
                <span>{short.format(spent[index])}</span>
                <span className="month-trend-plot"><i style={{ height: `${Math.max(0, spent[index] / most) * 100}%` }} /></span>
                <span>{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

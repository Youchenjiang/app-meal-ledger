import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "../i18n/react";
import { friendlyDate, friendlyMonth, shiftMonth } from "../appShell/dates";
import { formatAccountBalance } from "../manualLedger/balances";
import { formatAmountString } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { isMoneyIn, ledgerDateKey } from "../manualLedger/ledgerGroups";
import { recordTitle } from "../manualLedger/recordDisplay";
import { categoryHue, CategoryTile } from "../taxonomy/CategoryTile";
import { billsToCome } from "./budget";
import { MonthlyBudget } from "./MonthlyBudget";
import { MonthTrend } from "./MonthTrend";
import { spentMonthBefore, summarizeSpending, type SpendingSummary } from "./spending";

const TOP_CATEGORIES = 5;
const RECENT_ENTRIES = 5;

/** The question people open the app with: how much today, and how is the month going. */
export function SpendingOverview({ records, today, currency, onOpenLedger, notices, repeating }: Readonly<{
  records: readonly LocalLedgerRecord[];
  today: string;
  // Shown with zeros while nothing has been recorded this month.
  currency: string;
  onOpenLedger: (filter?: { month: string; category: string } | { recordId: string }) => void;
  /** What waits for a word from the user, shown right after the figures. */
  notices?: ReactNode;
  /** The entries that come back, shown last. */
  repeating?: ReactNode;
}>) {
  const { t } = useI18n();
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [showsAll, setShowsAll] = useState(false);
  const uncategorized = t("overview.uncategorized");
  const nothing: SpendingSummary = { currency, today: { spent: 0, count: 0 }, month: { spent: 0, income: 0, count: 0 }, categories: [] };
  const current = summarizeSpending(records, today, uncategorized);
  const [now = nothing] = current;
  const viewed = summarizeSpending(records, today, uncategorized, month);
  // The other month leads with the same currency, so the two can be compared.
  const main = viewed.find((summary) => summary.currency === now.currency) ?? viewed[0] ?? { ...nothing, currency: now.currency };
  const others = viewed.filter((summary) => summary !== main);
  const firstMonth = records.reduce((first, record) => {
    const recorded = ledgerDateKey(record).slice(0, 7);
    return record.recordState !== "voided" && recorded && recorded < first ? recorded : first;
  }, thisMonth);
  const monthName = month === thisMonth ? t("overview.thisMonth") : friendlyMonth(month, today);
  const recent = records
    .filter((record) => record.recordState !== "voided")
    .sort((a, b) => ledgerDateKey(b).localeCompare(ledgerDateKey(a)) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_ENTRIES);
  // Folding one category away would take as much room as showing it.
  const folds = !showsAll && main.categories.length > TOP_CATEGORIES + 1;
  const shown = folds ? main.categories.slice(0, TOP_CATEGORIES) : main.categories;
  const rest = folds ? main.categories.slice(TOP_CATEGORIES) : [];
  const before = main.month.count > 0 ? spentMonthBefore(records, today, month, main.currency) : null;

  return (
    <div className="spending">
      <div className="spending-top">
        <section className="spending-hero" aria-label={t("overview.spendingAria")}>
          <p className="spending-label">{t("overview.today")}</p>
          <div className="spending-now">
            <p className="spending-today">{formatAccountBalance(now.today.spent, now.currency)}</p>
            <p className="spending-count">{now.today.count > 0 ? t("overview.todayCount", { count: now.today.count }) : t("overview.todayNone")}</p>
          </div>
          <div className="spending-month-picker">
            <h2 aria-live="polite">{monthName}</h2>
            <button className="icon-button" type="button" aria-label={t("overview.previousMonth")} disabled={month <= firstMonth} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
            <button className="icon-button" type="button" aria-label={t("overview.nextMonth")} disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
          <div className="spending-month">
            <p><span>{t("overview.monthSpent")}</span><strong>{formatAccountBalance(main.month.spent, main.currency)}</strong></p>
            <p><span>{t("overview.monthIncome")}</span><strong>{formatAccountBalance(main.month.income, main.currency)}</strong></p>
          </div>
          {before !== null ? (
            <p className="spending-other">
              {month === thisMonth
                ? t("overview.spentByNow", { day: Number(today.slice(8, 10)), total: formatAccountBalance(before, main.currency) })
                : t("overview.spentMonthBefore", { total: formatAccountBalance(before, main.currency) })}
            </p>
          ) : null}
          {month === thisMonth ? (
            <MonthlyBudget
              currency={now.currency}
              spentIn={(planned) => current.find((summary) => summary.currency === planned)?.month.spent ?? 0}
              comingIn={(planned) => billsToCome(records, planned, today)}
              today={today}
              lastMonth={spentMonthBefore(records, `${thisMonth}-31`, thisMonth, now.currency)}
            />
          ) : null}
          {others.map((summary) => (
            <p className="spending-other" key={summary.currency}>
              {t("overview.otherCurrency", { currency: summary.currency, month: formatAccountBalance(summary.month.spent, summary.currency) })}
            </p>
          ))}
        </section>
        <div className="spending-side">
          {notices}
          {recent.length > 0 ? (
            <section className="spending-block" aria-labelledby="spending-recent">
              <header>
                <h2 id="spending-recent">{t("overview.recent")}</h2>
                <button className="quiet-action" type="button" onClick={() => onOpenLedger()}>{t("overview.seeAll")}</button>
              </header>
              <ul className="spending-recent">
                {recent.map((record) => (
                  <li key={record.id}>
                    <CategoryTile category={record.category} kind={record.kind} />
                    <button className="spending-category-name" type="button" onClick={() => onOpenLedger({ recordId: record.id })}>{recordTitle(record)}</button>
                    <span className={`spending-recent-amount ${isMoneyIn(record) ? "money-in" : ""}`}>
                      {isMoneyIn(record) ? "+" : ""}{formatAmountString(record.amount, record.currency)}
                    </span>
                    <span className="spending-recent-meta">
                      {[friendlyDate(ledgerDateKey(record), today), record.category].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      <div className="spending-more">
        <MonthTrend records={records} currency={main.currency} thisMonth={thisMonth} firstMonth={firstMonth} month={month} onMonth={setMonth} />

        {shown.length > 0 ? (
          <section className="spending-block" aria-labelledby="spending-categories">
            <h2 id="spending-categories">{t("overview.whereItWent", { month: monthName })}</h2>
            <ul className="spending-categories">
              {shown.map(({ category, amount, share }) => (
                <li key={category}>
                  <CategoryTile category={category} />
                  <button className="spending-category-name" type="button" onClick={() => onOpenLedger({ month, category: category === uncategorized ? "" : category })}>{category}</button>
                  <span className="spending-category-amount">{formatAccountBalance(amount, main.currency)}</span>
                  <span className="spending-bar" style={{ "--tile-hue": categoryHue(category) } as React.CSSProperties}>
                    <i style={{ width: `${Math.max(share * 100, 1.5)}%` }} />
                  </span>
                  <span className="spending-share">{t("overview.share", { percent: share < 0.01 ? "<1" : Math.round(share * 100) })}</span>
                </li>
              ))}
            </ul>
            {rest.length > 0 ? (
              <button className="quiet-action spending-rest" type="button" onClick={() => setShowsAll(true)}>
                {t("overview.restCategories", { count: rest.length, total: formatAccountBalance(rest.reduce((sum, { amount }) => sum + amount, 0), main.currency) })}
              </button>
            ) : null}
          </section>
        ) : null}
        {repeating}
      </div>
    </div>
  );
}

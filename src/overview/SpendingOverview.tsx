import { useI18n } from "../i18n/react";
import { friendlyDate } from "../appShell/dates";
import { formatAccountBalance } from "../manualLedger/balances";
import { formatAmountString } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { recordTitle } from "../manualLedger/recordDisplay";
import { categoryHue, CategoryTile } from "../taxonomy/CategoryTile";
import { summarizeSpending } from "./spending";

const TOP_CATEGORIES = 5;
const RECENT_ENTRIES = 5;

/** The question people open the app with: how much today, and how is the month going. */
export function SpendingOverview({ records, today, currency, onOpenLedger }: Readonly<{
  records: readonly LocalLedgerRecord[];
  today: string;
  // Shown with zeros while nothing has been recorded this month.
  currency: string;
  onOpenLedger: () => void;
}>) {
  const { t } = useI18n();
  const summaries = summarizeSpending(records, today, t("overview.uncategorized"));
  const [main, ...others] = summaries.length > 0
    ? summaries
    : [{ currency, today: { spent: 0, count: 0 }, month: { spent: 0, income: 0, count: 0 }, categories: [] }];
  const recent = records
    .filter((record) => record.recordState !== "voided")
    .sort((a, b) => dateKey(b).localeCompare(dateKey(a)) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_ENTRIES);
  const shown = main.categories.slice(0, TOP_CATEGORIES);
  const rest = main.categories.slice(TOP_CATEGORIES);

  return (
    <div className="spending">
      <section className="spending-hero" aria-label={t("overview.spendingAria")}>
        <p className="spending-label">{t("overview.today")}</p>
        <p className="spending-today">{formatAccountBalance(main.today.spent, main.currency)}</p>
        <p className="spending-count">{main.today.count > 0 ? t("overview.todayCount", { count: main.today.count }) : t("overview.todayNone")}</p>
        <div className="spending-month">
          <p><span>{t("overview.monthSpent")}</span><strong>{formatAccountBalance(main.month.spent, main.currency)}</strong></p>
          <p><span>{t("overview.monthIncome")}</span><strong>{formatAccountBalance(main.month.income, main.currency)}</strong></p>
        </div>
        {others.map((summary) => (
          <p className="spending-other" key={summary.currency}>
            {t("overview.otherCurrency", { today: formatAccountBalance(summary.today.spent, summary.currency), month: formatAccountBalance(summary.month.spent, summary.currency) })}
          </p>
        ))}
      </section>

      {shown.length > 0 ? (
        <section className="spending-block" aria-labelledby="spending-categories">
          <h2 id="spending-categories">{t("overview.whereItWent")}</h2>
          <ul className="spending-categories">
            {shown.map(({ category, amount, share }) => (
              <li key={category}>
                <CategoryTile category={category} />
                <span className="spending-category-name">{category}</span>
                <span className="spending-category-amount">{formatAccountBalance(amount, main.currency)}</span>
                <span className="spending-bar" style={{ "--tile-hue": categoryHue(category) } as React.CSSProperties}>
                  <i style={{ width: `${Math.max(share * 100, 1.5)}%` }} />
                </span>
                <span className="spending-share">{t("overview.share", { percent: share < 0.01 ? "<1" : Math.round(share * 100) })}</span>
              </li>
            ))}
          </ul>
          {rest.length > 0 ? (
            <p className="spending-rest">
              {t("overview.restCategories", { count: rest.length, total: formatAccountBalance(rest.reduce((sum, { amount }) => sum + amount, 0), main.currency) })}
            </p>
          ) : null}
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section className="spending-block" aria-labelledby="spending-recent">
          <header>
            <h2 id="spending-recent">{t("overview.recent")}</h2>
            <button className="quiet-action" type="button" onClick={onOpenLedger}>{t("overview.seeAll")}</button>
          </header>
          <ul className="spending-recent">
            {recent.map((record) => (
              <li key={record.id}>
                <CategoryTile category={record.category} kind={record.kind} />
                <span className="spending-recent-name">{recordTitle(record)}</span>
                <span className={`spending-recent-amount ${isMoneyIn(record) ? "money-in" : ""}`}>
                  {isMoneyIn(record) ? "+" : ""}{formatAmountString(record.amount, record.currency)}
                </span>
                <span className="spending-recent-meta">
                  {[friendlyDate(dateKey(record), today), record.category].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function dateKey(record: LocalLedgerRecord): string {
  return record.localDate || record.periodStart || record.periodEnd || record.createdAt.slice(0, 10);
}

function isMoneyIn(record: LocalLedgerRecord): boolean {
  return record.kind === "income" || record.kind === "refund" || record.kind === "fund-addition";
}

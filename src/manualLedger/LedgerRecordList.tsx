import { useId, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { useI18n } from "../i18n/react";
import { friendlyDate, friendlyMonth } from "../appShell/dates";
import { CategoryTile } from "../taxonomy/CategoryTile";
import { formatAccountBalance } from "./balances";
import { formatAmountString } from "./money";
import type { LocalLedgerRecord } from "./records";
import { recordMerchant, recordTitle } from "./recordDisplay";
import { isWaiting } from "../purchases/takeOver";
import { takesCategory } from "./SelectionBar";
import { flowTotals, groupByDay, groupByMonth, isMoneyIn, ledgerDateKey, type CurrencyTotal, type LedgerGroup } from "./ledgerGroups";

// Rows drawn before 顯示更早的記錄 is needed. Years of entries should not make
// opening the page slow.
const PAGE_SIZE = 200;

type ListProps = Readonly<{
  records: readonly LocalLedgerRecord[];
  today: string;
  // Days only make sense while the list is in date order; any other order is
  // one flat list whose rows carry their own date.
  byDay: boolean;
  onEdit: (id: string) => void;
  // Off while the page already states the total of a filtered list.
  showOnlyMonth: boolean;
  // The entries chosen to be changed together, or null while not choosing.
  selected: ReadonlySet<string> | null;
  onToggle: (id: string) => void;
}>;

/** The confirmed records, read the way a day is remembered: by date, newest first. */
export function LedgerRecordList({ records, today, byDay, onEdit, showOnlyMonth, selected, onToggle }: ListProps) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(PAGE_SIZE);
  // Totals always cover the whole day or month, never just the rows drawn.
  const drawn = new Set(records.slice(0, limit).map((record) => record.id));
  const onlyDrawn = (group: LedgerGroup) => group.records.filter((record) => drawn.has(record.id));
  // While nothing has been backed up, marking every row says nothing; the page
  // says it once. The mark returns when it tells two rows apart.
  const markLocal = records.some((record) => record.status !== "local-only");
  const rows = (list: readonly LocalLedgerRecord[], showDate: boolean) => list.map((record) => (
    <LedgerRecordRow key={record.id} record={record} today={today} showDate={showDate} markLocal={markLocal}
      onEdit={selected ? undefined : () => onEdit(record.id)}
      choice={selected ? { chosen: selected.has(record.id), onToggle: () => onToggle(record.id) } : undefined} />
  ));
  const months = byDay ? groupByMonth(records) : [];

  return (
    <>
      {byDay ? months.map((month) => {
        const days = groupByDay(month.records).filter((day) => onlyDrawn(day).length > 0);
        return days.length > 0 ? (
          <div className="ledger-month" key={month.key}>
            {months.length > 1 || showOnlyMonth ? (
              <div className="ledger-month-heading">
                <h2>{friendlyMonth(month.key, today)}</h2>
                <span><FlowSummary records={month.records} /></span>
              </div>
            ) : null}
            {days.map((day) => (
              <section className="ledger-day-section" key={day.key}>
                <div className="ledger-section-heading">
                  <h3>{friendlyDate(day.key, today)}</h3>
                  <span><FlowSummary records={day.records} /></span>
                </div>
                <div className="ledger-section-rows">{rows(onlyDrawn(day), false)}</div>
              </section>
            ))}
          </div>
        ) : null;
      }) : (
        <section className="ledger-day-section">
          <div className="ledger-section-rows">{rows(records.slice(0, limit), true)}</div>
        </section>
      )}
      {records.length > limit ? (
        <button className="quiet-action ledger-more" type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)}>
          {t("ledger.showMore", { count: records.length - limit })}
        </button>
      ) : null}
      {markLocal ? null : <p className="ledger-local-note">{t("ledger.allLocalOnly")}</p>}
    </>
  );
}

/** Voided records, out of the way of the ledger but one tap from coming back. */
export function VoidedRecords({ records, today, onRestore }: Readonly<{
  records: readonly LocalLedgerRecord[];
  today: string;
  onRestore: (id: string) => void;
}>) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(PAGE_SIZE);
  if (records.length === 0) return null;
  return (
    <details className="voided-records">
      <summary>{t("ledger.voidedCount", { count: records.length })}</summary>
      <div className="ledger-section-rows">
        {records.slice(0, limit).map((record) => (
          <LedgerRecordRow key={record.id} record={record} today={today} showDate markLocal={false} onRestore={() => onRestore(record.id)} />
        ))}
      </div>
      {records.length > limit ? (
        <button className="quiet-action ledger-more" type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)}>
          {t("ledger.showMore", { count: records.length - limit })}
        </button>
      ) : null}
    </details>
  );
}

// Glue each code to its amount with a non-breaking space. The summary wraps
// once a day holds several currencies, and a normal space lets the break land
// inside a total, leaving "JPY" stranded above its own number.
function joinTotals(totals: readonly CurrencyTotal[]): string {
  return totals.map(({ currency, amount }) => formatAccountBalance(amount, currency).replace(" ", "\u00A0")).join(" · ");
}

export function FlowSummary({ records }: Readonly<{ records: readonly LocalLedgerRecord[] }>) {
  const { t } = useI18n();
  const { spent, income } = flowTotals(records);
  return [
    spent.length > 0 ? t("ledger.spentTotal", { total: joinTotals(spent) }) : "",
    income.length > 0 ? t("ledger.incomeTotal", { total: joinTotals(income) }) : "",
  ].filter(Boolean).join("　");
}

function accountLine(record: LocalLedgerRecord, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (record.kind === "transfer") {
    return t("app.metaTransfer", { account: record.accountName, target: record.transferAccountName || t("common.destination") });
  }
  if (record.kind === "fund-addition") {
    return t("app.metaFundAddition", { account: record.accountName, reason: record.reason || t("common.initialFunding") });
  }
  // An entry nobody named is titled by its category already.
  if (record.category && recordTitle(record) === record.category) return record.accountName;
  return t("app.metaDefault", { account: record.accountName, category: record.category || record.reason || t("common.needCategory") });
}

function periodLabel(record: LocalLedgerRecord, today: string): string {
  const { periodStart, periodEnd } = record;
  if (record.localDate || !periodStart || !periodEnd || periodStart === periodEnd) return "";
  return `${friendlyDate(periodStart, today)} – ${friendlyDate(periodEnd, today)}`;
}

/** The line under the name: when, with whom, and from which account. */
function RecordMeta({ record, today, showDate, markLocal }: Readonly<{ record: LocalLedgerRecord; today: string; showDate: boolean; markLocal: boolean }>) {
  const { t } = useI18n();
  const party = recordMerchant(record) || record.reason;
  const merchant = party === recordTitle(record) ? "" : party;
  const metaLine = accountLine(record, t);
  const date = periodLabel(record, today) || (showDate ? friendlyDate(ledgerDateKey(record), today) : "");
  return (
    <span className={`record-meta ${date ? "has-date" : ""}`}>
      {date ? <span className="record-date" title={ledgerDateKey(record)}>{date}</span> : null}
      {merchant ? <span className="record-merchant" title={merchant}>{merchant}</span> : null}
      <span className="record-detail-line" title={metaLine}>{metaLine}</span>
      {isWaiting(record) ? <em className="record-status record-waiting">{t("purchases.waiting")}</em> : null}
      {markLocal && record.status === "local-only" ? <em className="record-status">{t("ledger.localOnly")}</em> : null}
    </span>
  );
}

function LedgerRecordRow({ record, today, showDate, markLocal, onEdit, onRestore, choice }: Readonly<{
  record: LocalLedgerRecord;
  today: string;
  showDate: boolean;
  markLocal: boolean;
  onEdit?: () => void;
  onRestore?: () => void;
  choice?: Readonly<{ chosen: boolean; onToggle: () => void }>;
}>) {
  const { t } = useI18n();
  const titleId = useId();
  const isVoided = record.recordState === "voided";
  const ChoiceMark = choice?.chosen ? CheckCircle2 : Circle;
  // The title, merchant, and account · category line can all be shortened by
  // an ellipsis, and an ellipsis changes what is painted, not what exists: the
  // full value goes in a title so a clipped name is still readable.
  const itemName = recordTitle(record);
  return (
    <article className={`ledger-record-card ${isVoided ? "voided-record" : ""}`}>
      {choice ? (
        <span className={`record-choice ${choice.chosen ? "is-chosen" : ""}`}>
          {takesCategory(record) ? <ChoiceMark size={24} aria-hidden="true" /> : null}
        </span>
      ) : <CategoryTile category={record.category} kind={record.kind} size={36} />}
      <span className="record-name">
        <strong className="record-item" id={titleId} title={itemName}>{itemName}</strong>
      </span>
      <span className={`record-amount ${isMoneyIn(record) ? "money-in" : ""}`}>
        <strong>{isMoneyIn(record) ? "+" : ""}{formatAmountString(record.amount, record.currency)}</strong>
      </span>
      <RecordMeta record={record} today={today} showDate={showDate} markLocal={markLocal} />
      {/* Covers the row, so the whole entry is the target instead of a 22px
          icon. Deleting lives in the editor, one deliberate step away. */}
      {onRestore ? <button className="quiet-action record-restore" type="button" aria-describedby={titleId} onClick={onRestore}>{t("ai.undo")}</button> : null}
      {choice && takesCategory(record) ? <button className="record-open" type="button" role="checkbox" aria-checked={choice.chosen} aria-labelledby={titleId} onClick={choice.onToggle} /> : null}
      {onEdit ? <button className="record-open" type="button" aria-label={t("ledger.edit")} aria-describedby={titleId} onClick={onEdit} /> : null}
    </article>
  );
}

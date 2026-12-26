import { useState } from "react";
import { X } from "lucide-react";
import { friendlyDate } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAmountString } from "../manualLedger/money";
import { recordTitle } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { isRepeating, nextRepeatDate, type DueRepeat } from "../manualLedger/repeats";
import type { Repeats } from "../manualLedger/useRepeats";
import { CategoryTile } from "../taxonomy/CategoryTile";

const NAMES_IN_MESSAGE = 3;

/** What came due this month: what was recorded, and what still needs a word. */
export function RepeatsDue({ repeats, today, onUndo }: Readonly<{
  repeats: Repeats;
  today: string;
  onUndo: (ids: string[]) => void;
}>) {
  const { t } = useI18n();
  const { due, recorded } = repeats;
  if (due.length === 0 && recorded.length === 0) return null;
  const names = recorded.slice(0, NAMES_IN_MESSAGE).map((record) => `${recordTitle(record)} ${formatAmountString(record.amount, record.currency)}`).join(t("repeat.nameSeparator"));

  return (
    <section className="repeats-due" aria-label={t("repeat.dueAria")}>
      {recorded.length > 0 ? (
        <output className="import-result">
          <span>{t(recorded.length > NAMES_IN_MESSAGE ? "repeat.recordedMore" : "repeat.recorded", { names, count: recorded.length })}</span>
          <button className="quiet-action" type="button" onClick={() => {
            // The latest one carries the repeat, so it goes first.
            onUndo(recorded.map((record) => record.id).reverse());
            repeats.dismiss();
          }}>{t("ai.undo")}</button>
          <button className="icon-button" type="button" aria-label={t("common.close")} onClick={repeats.dismiss}><X size={18} aria-hidden="true" /></button>
        </output>
      ) : null}
      {due.length > 0 ? (
        <>
          <h2>{t("repeat.dueTitle")}</h2>
          <ul>
            {due.map((item) => <DueRow key={`${item.record.id}:${item.date}`} item={item} today={today} onRecord={repeats.record} onSkip={repeats.skip} />)}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function DueRow({ item: { record, date }, today, onRecord, onSkip }: Readonly<{
  item: DueRepeat;
  today: string;
  onRecord: Repeats["record"];
  onSkip: Repeats["skip"];
}>) {
  const { t } = useI18n();
  // What arrives in another currency cannot follow a new amount.
  const asksAmount = record.recurrenceAmountMode === "variable" && record.transferMode !== "cross-currency";
  const [amount, setAmount] = useState(asksAmount ? "" : record.amount);
  const [problem, setProblem] = useState<string | null>(null);
  const name = recordTitle(record);
  const last = formatAmountString(record.amount, record.currency);
  return (
    <li>
      <form onSubmit={(event) => {
        event.preventDefault();
        setProblem(amount.trim() ? onRecord(record.id, date, amount) : t("repeat.amountNeeded"));
      }}>
        <CategoryTile category={record.category} kind={record.kind} />
        <span className="spending-recent-name">{name}</span>
        {asksAmount ? null : <span className="spending-recent-amount">{last}</span>}
        <span className="spending-recent-meta">{[friendlyDate(date, today), record.accountName, asksAmount ? t("repeat.lastTime", { amount: last }) : ""].filter(Boolean).join(" · ")}</span>
        <div className="repeats-due-actions">
          {asksAmount ? <input type="text" inputMode="decimal" autoComplete="off" aria-label={t("repeat.amountFor", { name })} placeholder={t("repeat.amountPlaceholder")} value={amount} onChange={(event) => { setAmount(event.target.value); setProblem(null); }} /> : null}
          <button className="primary-action" type="submit" aria-label={t("repeat.recordFor", { name })}>{t("repeat.record")}</button>
          <button className="quiet-action" type="button" aria-label={t("repeat.skipFor", { name })} onClick={() => onSkip(record.id, date)}>{t("repeat.skip")}</button>
        </div>
        {problem ? <p className="form-error" role="alert">{problem}</p> : null}
      </form>
    </li>
  );
}

/** Every monthly entry in one place, so a forgotten subscription can be found and stopped. */
export function RepeatList({ records, today, onOpen }: Readonly<{
  records: readonly LocalLedgerRecord[];
  today: string;
  onOpen: (recordId: string) => void;
}>) {
  const { t } = useI18n();
  const repeating = records.filter(isRepeating)
    .map((record) => ({ record, next: nextRepeatDate(record, today) }))
    .sort((a, b) => Number(a.record.recurrenceStatus === "paused") - Number(b.record.recurrenceStatus === "paused") || a.next.localeCompare(b.next));
  if (repeating.length === 0) return null;
  return (
    <section className="spending-block repeats-list" aria-labelledby="repeats-list">
      <h2 id="repeats-list">{t("repeat.listTitle")}</h2>
      <ul className="spending-recent">
        {repeating.map(({ record, next }) => (
          <li key={record.id}>
            <CategoryTile category={record.category} kind={record.kind} />
            <button className="spending-category-name" type="button" onClick={() => onOpen(record.id)}>{recordTitle(record)}</button>
            <span className="spending-recent-amount">{record.recurrenceAmountMode === "variable" ? t("repeat.varies") : formatAmountString(record.amount, record.currency)}</span>
            <span className="spending-recent-meta">
              {record.recurrenceStatus === "paused" ? t("ledger.pausedBadge") : next <= today ? t("repeat.waiting") : [
                t("repeat.next", { date: friendlyDate(next, today) }),
                t(record.recurrenceChoice === "auto-record-next-cycle" ? "repeat.byItself" : "repeat.asksFirst"),
              ].join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

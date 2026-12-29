import { friendlyDate, localToday } from "../appShell/dates";
import { ConfirmActionButton } from "../appShell/ConfirmActionButton";
import { t as translate } from "../i18n";
import { useI18n } from "../i18n/react";
import { formatAmountString } from "./money";
import type { EditableRecordFields, LocalLedgerRecord } from "./records";
import { firstRepeatDate, isRepeating, nextRepeatDate, withRepeatDate } from "./repeats";
import { RepeatFields, type RepeatChoices } from "./RepeatFields";

const BEHAVIOR = {
  "auto-record-next-cycle": "capture.autoRecordNextCycle",
  "prompt-next-cycle": "capture.promptNextCycle",
  "current-cycle-only": "capture.currentCycleOnly",
} as const;

export function repeatChoicesOf(record: LocalLedgerRecord): RepeatChoices {
  return { choice: record.recurrenceChoice, amountMode: record.recurrenceAmountMode, every: record.repeatEvery ?? "month" };
}

/** Only expenses, income, and transfers can come back, as in the capture form. */
export function canComeBack({ kind }: LocalLedgerRecord): boolean {
  return kind === "expense" || kind === "income" || kind === "transfer";
}

function comesBack({ recurrenceStatus }: LocalLedgerRecord): boolean {
  return recurrenceStatus === "active" || recurrenceStatus === "paused";
}

/** The chosen repeat as changes to the entry, and nothing when it stays as it was. */
export function repeatPatch(record: LocalLedgerRecord, value: RepeatChoices, open: boolean): Partial<EditableRecordFields> {
  if (!canComeBack(record)) return {};
  const before = repeatChoicesOf(record);
  const changed = value.choice !== before.choice || value.amountMode !== before.amountMode || value.every !== before.every;
  // Switched on again after it was stopped, with the same choice as then.
  const resumed = open && !comesBack(record) && value.choice !== "current-cycle-only";
  if (!changed && !resumed) return {};
  return {
    recurrenceChoice: value.choice,
    recurrenceAmountMode: value.amountMode,
    repeatEvery: value.every,
    recurrenceStatus: value.choice === "current-cycle-only" ? "inactive" : "active",
  };
}

// When an entry comes back, or would if it started to: from the day in the form,
// which may not be saved yet.
function nextRepeatText(record: LocalLedgerRecord, localDate: string): string {
  if (!localDate) return "";
  const today = localToday();
  const next = isRepeating(record)
    ? nextRepeatDate(withRepeatDate({ ...record, localDate }, record, today), today)
    : firstRepeatDate(localDate, today, undefined, record.repeatEvery);
  return translate("repeat.next", { date: friendlyDate(next, today) });
}

type RecordRepeatProps = Readonly<{
  record: LocalLedgerRecord;
  /** The amount and the day in the form, which may not be saved yet. */
  amount: string;
  localDate: string;
  value: RepeatChoices;
  onChange: (changes: Partial<RepeatChoices>) => void;
  /** Whether all of the settings show, and not only the line that sums them up. */
  open: boolean;
  onOpen: (open: boolean) => void;
  onUpdate?: (patch: Partial<EditableRecordFields>) => void;
}>;

/** How an entry comes back: one line while it is left alone, and its settings once they are asked for. */
export function RecordRepeat(props: RecordRepeatProps) {
  const { record, localDate, value, onChange, open, onOpen } = props;
  const { t } = useI18n();
  const repeating = comesBack(record);
  if (!canComeBack(record)) return null;
  if (!open && !repeating) {
    const start = () => {
      onOpen(true);
      // Asking for a repeat means one is wanted: start from the safe
      // "ask me first" choice instead of leaving it off.
      if (record.recurrenceChoice === "current-cycle-only") onChange({ choice: "prompt-next-cycle" });
    };
    return <button className="set-recurrence-toggle" type="button" onClick={start}>{t("ledger.setRecurrence")}</button>;
  }
  const collapse = () => {
    // Closing this on an entry that does not repeat takes the unsaved choice
    // back; one that does keeps its settings.
    if (!repeating) onChange(repeatChoicesOf(record));
    onOpen(false);
  };
  return (
    <fieldset className="recurrence-control full-span" aria-label={t("capture.nextCycleLegend")}>
      <legend>
        {t("capture.nextCycleLegend")}
        {open && value.choice !== "current-cycle-only" ? (
          <span className="recurrence-legend-date">{" · "}{nextRepeatText({ ...record, repeatEvery: value.every }, localDate)}</span>
        ) : null}
      </legend>
      {open ? (
        <>
          <RepeatFields id="record-editor-recurrence-choice" value={value} autoRecordAllowed={value.amountMode === "fixed" && Boolean(props.amount.trim())} onChange={onChange} />
          <button className="collapse-recurrence" type="button" onClick={collapse}>
            <span aria-hidden="true">▴</span>
            {t("ledger.collapseRecurrence")}
          </button>
        </>
      ) : <RepeatSummary {...props} />}
    </fieldset>
  );
}

function RepeatSummary({ record, amount, localDate, value, onOpen, onUpdate }: RecordRepeatProps) {
  const { t } = useI18n();
  const active = record.recurrenceStatus === "active";
  const varies = value.amountMode === "variable";
  const amountMode = t(varies ? "ledger.variableAmount" : "ledger.fixedAmount");
  const cost = varies || !amount.trim() ? amountMode : formatAmountString(amount, record.currency);
  return (
    <div className="recurrence-summary">
      <div className="recurrence-summary-schedule">
        <strong>{nextRepeatText({ ...record, repeatEvery: value.every }, localDate)}</strong>
        {active ? null : <span className="recurrence-paused-badge">{t("ledger.pausedBadge")}</span>}
      </div>
      <span className="recurrence-summary-text">{t(`repeat.every.${value.every}`)} · {t(BEHAVIOR[value.choice])} · {cost}</span>
      <div className="recurrence-summary-actions">
        {onUpdate ? (
          <>
            <button className="secondary-action" type="button" onClick={() => onUpdate({ recurrenceStatus: active ? "paused" : "active" })}>
              {t(active ? "ledger.pauseCycle" : "ledger.resumeCycle")}
            </button>
            <ConfirmActionButton label={t("ledger.cancelCycle")} message={t("ledger.cancelCycleConfirm")} onConfirm={() => onUpdate({ recurrenceStatus: "cancelled" })} />
          </>
        ) : null}
        <button className="quiet-action" type="button" onClick={() => onOpen(true)}>{t("ledger.editCycleSettings")}</button>
      </div>
    </div>
  );
}

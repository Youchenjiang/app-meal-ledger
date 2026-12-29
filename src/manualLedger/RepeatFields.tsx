import type { RecurrenceAmountMode, RecurrenceChoice, RepeatEvery } from "../appShell/drafts";
import { useI18n } from "../i18n/react";
import { RepeatEveryOptions } from "./RepeatEveryOptions";

export type RepeatChoices = Readonly<{ choice: RecurrenceChoice; amountMode: RecurrenceAmountMode; every: RepeatEvery }>;

/** What happens next time: nothing, a question, or an entry of its own. */
export function RepeatFields({ id, value, autoRecordAllowed, onChange }: Readonly<{
  id: string;
  value: RepeatChoices;
  autoRecordAllowed: boolean;
  onChange: (changes: Partial<RepeatChoices>) => void;
}>) {
  const { t } = useI18n();
  const { choice, amountMode, every } = value;
  const setVaries = (varies: boolean) => onChange({
    amountMode: varies ? "variable" : "fixed",
    // An amount that changes cannot be recorded without asking.
    ...(varies && choice === "auto-record-next-cycle" ? { choice: "prompt-next-cycle" } : {}),
  });
  return (
    <>
      <label htmlFor={id} className="recurrence-behavior-label">
        <span>{t("capture.recordBehavior")}</span>
      </label>
      <div className="recurrence-behavior">
        <select id={id} value={choice} onChange={(event) => onChange({ choice: event.target.value as RecurrenceChoice })}>
          <option value="current-cycle-only">{t("capture.currentCycleOnly")}</option>
          <option value="prompt-next-cycle">{t("capture.promptNextCycle")}</option>
          <option value="auto-record-next-cycle" disabled={!autoRecordAllowed}>{t("capture.autoRecordNextCycle")}</option>
        </select>
      </div>
      {choice === "current-cycle-only" ? (
        <p className="field-help">{t("ledger.currentCycleOnlyHint")}</p>
      ) : (
        <>
          <label className="repeat-every">
            <span>{t("repeat.howOften")}</span>
            <select value={every} onChange={(event) => onChange({ every: event.target.value as RepeatEvery })}><RepeatEveryOptions /></select>
          </label>
          <label className="checkbox-field inline-checkbox">
            <input type="checkbox" checked={amountMode === "variable"} onChange={(event) => setVaries(event.target.checked)} />
            <span>{t("capture.amountMayVary")}</span>
          </label>
        </>
      )}
      {choice === "auto-record-next-cycle" && !autoRecordAllowed ? <p className="field-help">{t("capture.autoRecordHint")}</p> : null}
    </>
  );
}

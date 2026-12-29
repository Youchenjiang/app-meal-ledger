import { useState } from "react";
import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAmountString } from "./money";
import { recordMerchant, recordTitle } from "./recordDisplay";
import type { LocalLedgerRecord } from "./records";

// Money usually comes back for something recent; the search finds the rest.
const SHOWN = 5;

type RefundPickerProps = Readonly<{
  expenses: readonly LocalLedgerRecord[];
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
}>;

/** Finds the expenses that a refund gives back, newest first. */
export function RefundPicker({ expenses, selectedIds, onChange }: RefundPickerProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const today = localToday();
  const wanted = query.trim().toLocaleLowerCase();
  const newestFirst = [...expenses].sort((left, right) => right.localDate.localeCompare(left.localDate) || right.createdAt.localeCompare(left.createdAt));
  const selected = newestFirst.filter((expense) => selectedIds.includes(expense.id));
  const found = newestFirst.filter((expense) => !selectedIds.includes(expense.id)
    && [expense.itemName, expense.counterparty, expense.amount, expense.localDate, expense.category].some((text) => text.toLocaleLowerCase().includes(wanted)));
  const toggle = (id: string) => onChange(selectedIds.includes(id) ? selectedIds.filter((other) => other !== id) : [...selectedIds, id]);

  return (
    <fieldset className="refund-picker full-span">
      <legend>{t("field.originalExpense")}</legend>
      {expenses.length > SHOWN ? (
        <input type="search" aria-label={t("capture.findExpense")} placeholder={t("capture.findExpense")} value={query} onChange={(event) => setQuery(event.target.value)} />
      ) : null}
      {[...selected, ...found.slice(0, SHOWN)].map((expense) => {
        const title = recordTitle(expense);
        const merchant = recordMerchant(expense);
        return (
          <label className="refund-option" key={expense.id}>
            <input type="checkbox" checked={selectedIds.includes(expense.id)} onChange={() => toggle(expense.id)} />
            <span>
              <strong>{title}</strong>
              <small>{[friendlyDate(expense.localDate, today), merchant === title ? "" : merchant].filter(Boolean).join(" · ")}</small>
            </span>
            <span className="refund-option-amount">{formatAmountString(expense.amount, expense.currency)}</span>
          </label>
        );
      })}
      {selected.length + found.length === 0 ? <p className="field-help">{expenses.length === 0 ? t("capture.noExpenseYet") : t("capture.noExpenseFound")}</p> : null}
      {found.length > SHOWN ? <p className="field-help">{t("capture.moreExpenses", { count: found.length - SHOWN })}</p> : null}
    </fieldset>
  );
}

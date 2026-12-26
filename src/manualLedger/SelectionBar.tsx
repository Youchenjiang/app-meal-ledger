import { CategoryOptions } from "./CategoryOptions";
import { useState } from "react";
import { useI18n } from "../i18n/react";
import type { LocalLedgerRecord } from "./records";

/** Moves between accounts have no category to change. */
export function takesCategory(record: LocalLedgerRecord): boolean {
  return record.kind === "expense" || record.kind === "income" || Boolean(record.category);
}

/** Gives every chosen entry one category, the way a list of wallet payments gets sorted out. */
export function SelectionBar({ count, total, categories, onSelectAll, onApply, onCancel }: Readonly<{
  count: number;
  // How many entries on the page can be chosen.
  total: number;
  categories: readonly string[];
  onSelectAll: () => void;
  onApply: (category: string) => void;
  onCancel: () => void;
}>) {
  const { t } = useI18n();
  const [category, setCategory] = useState("");
  return (
    <section className="undo-toast selection-bar" aria-label={t("ledger.selectAria")}>
      <div>
        <output>{t("ledger.selected", { count })}</output>
        {count < total ? <button className="quiet-action" type="button" onClick={onSelectAll}>{t("ledger.selectAll", { count: total })}</button> : null}
        <button className="quiet-action" type="button" onClick={onCancel}>{t("common.cancel")}</button>
      </div>
      <div>
        <select aria-label={t("ledger.newCategory")} value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">{t("ledger.newCategory")}</option>
          <CategoryOptions categories={categories} />
        </select>
        <button className="primary-action" type="button" disabled={count === 0 || !category} onClick={() => onApply(category)}>{t("ledger.applyCategory")}</button>
      </div>
    </section>
  );
}

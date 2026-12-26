import { t } from "../i18n";
import type { DraftForm } from "../appShell/drafts";
import type { LocalLedgerRecord } from "./records";

const kindLabelKeys: Record<DraftForm["kind"], string> = {
  expense: "kind.expense",
  income: "kind.income",
  transfer: "kind.transfer",
  refund: "kind.refund",
  "fund-addition": "kind.fundAddition",
  adjustment: "kind.adjustment",
  "unresolved-expense": "kind.unresolvedExpense",
};

export function kindLabel(kind: DraftForm["kind"]): string {
  return t(kindLabelKeys[kind]);
}

// Dialogue titles and aria labels use this, where a name is all the context the
// user gets: a transfer spells out both accounts, and a record with no
// counterparty of its own falls back to its translated kind. The kind used to
// be interpolated raw, so an expense with nothing filled in was titled
// "unresolved-expense" on screen.
export function recordDisplayName(record: LocalLedgerRecord): string {
  return record.kind === "transfer" ? t("app.recordTransfer", { account: record.accountName, target: record.transferAccountName || t("common.destination") }) : record.counterparty || record.reason || kindLabel(record.kind);
}

// The row title leads with the purchased item (品項) when one exists; the
// merchant/source stays visible as the second line of the name cell. A transfer
// is titled by its kind, because its accounts are already the meta line below —
// spelling them out in both places is the duplication the row was meant to lose.
export function recordTitle(record: LocalLedgerRecord): string {
  if (record.itemName && !record.itemNameMissing) return record.itemName;
  if (record.kind === "transfer") return kindLabel(record.kind);
  // "商家不詳" names nothing, so the category stands in for it.
  return recordMerchant(record) || record.reason || record.category || kindLabel(record.kind);
}

/** The merchant or source when it is known, and nothing when it is 不詳. */
export function recordMerchant(record: LocalLedgerRecord): string {
  return record.counterpartyMissing ? "" : record.counterparty.trim();
}

// Opening balances (期初餘額) are the account's starting point, not a
// transaction: they are excluded from the ledger history and surfaced on the
// account report card instead. All account-setup flows create them through
// createInitialFundingDraft without a source, so the counterparty is always
// the hard-coded "Initial funds" marker.
export function isOpeningBalance(record: LocalLedgerRecord): boolean {
  return record.kind === "fund-addition" && record.counterparty === "Initial funds";
}

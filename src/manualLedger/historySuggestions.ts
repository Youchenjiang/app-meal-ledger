import type { DraftForm } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import type { LocalLedgerRecord } from "./records";

const MOST_SHOWN = 3;

type Patch = Partial<Pick<DraftForm, "counterparty" | "itemName" | "category" | "amount" | "account" | "currency">>;

/** One earlier entry to go by, holding only what a tap would fill in. */
export type HistorySuggestion = Readonly<{ id: string; patch: Patch }>;

type Name = "counterparty" | "itemName";
type Names = Readonly<Record<Name, string>>;

/** The names of an entry; 不詳 stands for none. */
function namesOf(record: LocalLedgerRecord): Names {
  return {
    counterparty: record.counterpartyMissing ? "" : record.counterparty.trim(),
    itemName: record.itemNameMissing ? "" : record.itemName.trim(),
  };
}

/** What a tap would change: the name being typed, and whatever is still empty. */
function patchFrom(field: Name, form: DraftForm, record: LocalLedgerRecord, names: Names, account: LocalAccount | undefined): Patch {
  const other = field === "itemName" ? "counterparty" : "itemName";
  const patch: Patch = {};
  if (names[field] !== form[field].trim()) patch[field] = names[field];
  if (names[other] && !form[other].trim()) patch[other] = names[other];
  if (record.category && !form.category) patch.category = record.category;
  if (account && account.name !== form.account) Object.assign(patch, { account: account.name, currency: account.currency });
  if (account && !form.amount.trim()) patch.amount = record.amount;
  return patch;
}

/**
 * Earlier entries whose shop or item goes on from what is being typed, the
 * latest first. A tap completes that name and fills what is still empty; the
 * amount and category the user already chose stay as they are.
 */
export function suggestFromHistory(
  field: Name,
  form: DraftForm,
  records: readonly LocalLedgerRecord[],
  accounts: readonly LocalAccount[],
): HistorySuggestion[] {
  const typed = form[field].trim().toLocaleLowerCase();
  if (!typed || (form.kind !== "expense" && form.kind !== "income")) return [];
  const suggestions = new Map<string, HistorySuggestion>();
  const matching = records
    .filter((record) => record.recordState === "active" && record.kind === form.kind && !record.linkedRecordId)
    .map((record) => ({ record, names: namesOf(record) }))
    .filter(({ names }) => names[field].toLocaleLowerCase().includes(typed))
    .sort((a, b) => b.record.localDate.localeCompare(a.record.localDate) || b.record.createdAt.localeCompare(a.record.createdAt));

  for (const { record, names } of matching) {
    const account = accounts.find((item) => item.id === record.accountId && !item.closedAt);
    const patch = patchFrom(field, form, record, names, account);
    // A price that changed is the same thing bought again; the latest one stands for it.
    const key = JSON.stringify([names, record.category, record.accountId]);
    if (Object.keys(patch).length > 0 && !suggestions.has(key)) suggestions.set(key, { id: record.id, patch });
    if (suggestions.size === MOST_SHOWN) break;
  }
  return [...suggestions.values()];
}

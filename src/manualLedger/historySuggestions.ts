import type { DraftForm } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import type { LocalLedgerRecord } from "./records";

const MOST_SHOWN = 3;

type Patch = Partial<Pick<DraftForm, "counterparty" | "itemName" | "category" | "amount" | "account" | "currency">>;

/** One earlier entry to go by, holding only what a tap would fill in. */
export type HistorySuggestion = Readonly<{ id: string; patch: Patch }>;

function known(name: string, missing: boolean): string {
  return missing ? "" : name.trim();
}

/**
 * Earlier entries whose shop or item goes on from what is being typed, the
 * latest first. A tap completes that name and fills what is still empty; the
 * amount and category the user already chose stay as they are.
 */
export function suggestFromHistory(
  field: "counterparty" | "itemName",
  form: DraftForm,
  records: readonly LocalLedgerRecord[],
  accounts: readonly LocalAccount[],
): HistorySuggestion[] {
  const typed = form[field].trim().toLocaleLowerCase();
  if (!typed || (form.kind !== "expense" && form.kind !== "income")) return [];
  const suggestions = new Map<string, HistorySuggestion>();
  const matching = records
    .filter((record) => record.recordState === "active" && record.kind === form.kind && !record.linkedRecordId)
    .map((record) => ({ record, names: { counterparty: known(record.counterparty, record.counterpartyMissing), itemName: known(record.itemName, record.itemNameMissing) } }))
    .filter(({ names }) => names[field].toLocaleLowerCase().includes(typed))
    .sort((a, b) => b.record.localDate.localeCompare(a.record.localDate) || b.record.createdAt.localeCompare(a.record.createdAt));

  for (const { record, names } of matching) {
    const account = accounts.find((item) => item.id === record.accountId && !item.closedAt);
    const patch: Patch = {
      ...(names[field] !== form[field].trim() ? { [field]: names[field] } : {}),
      ...(["counterparty", "itemName"] as const).reduce<Patch>((rest, other) => other !== field && names[other] && !form[other].trim() ? { ...rest, [other]: names[other] } : rest, {}),
      ...(record.category && !form.category ? { category: record.category } : {}),
      ...(account && account.name !== form.account ? { account: account.name, currency: account.currency } : {}),
      ...(!form.amount.trim() && account ? { amount: record.amount } : {}),
    };
    // A price that changed is the same thing bought again; the latest one stands for it.
    const key = JSON.stringify([names, record.category, record.accountId]);
    if (Object.keys(patch).length > 0 && !suggestions.has(key)) suggestions.set(key, { id: record.id, patch });
    if (suggestions.size === MOST_SHOWN) break;
  }
  return [...suggestions.values()];
}

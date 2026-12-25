import type { LocalLedgerRecord } from "../manualLedger/records";
import { FALLBACK_EXPENSE_CATEGORY, FALLBACK_INCOME_CATEGORY, type LocalParseHistoryEntry } from "./localParse";
import type { AiSuggestionInput } from "./parse";

const HISTORY_LIMIT = 200;

function newestFirst(records: readonly LocalLedgerRecord[]): LocalLedgerRecord[] {
  return records
    .filter((record) => record.recordState !== "voided")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** What the user bought before, newest first, so a repeat keeps its category. */
export function captureHistory(records: readonly LocalLedgerRecord[]): LocalParseHistoryEntry[] {
  return newestFirst(records)
    .filter((record) => (record.kind === "expense" || record.kind === "income") && record.category)
    .slice(0, HISTORY_LIMIT)
    .map((record) => ({
      itemName: record.itemNameMissing ? "" : record.itemName,
      counterparty: record.counterpartyMissing ? "" : record.counterparty,
      category: record.category,
    }));
}

/**
 * The account an entry uses when nobody says one: the account of the last
 * entry, then the first account that exists.
 */
export function defaultCaptureAccount(
  accounts: ReadonlyArray<{ id: string; name: string }>,
  records: readonly LocalLedgerRecord[],
): string {
  const lastUsed = newestFirst(records).find((record) => record.kind !== "fund-addition"
    && accounts.some((account) => account.id === record.accountId));
  return accounts.find((account) => account.id === lastUsed?.accountId)?.name ?? accounts[0]?.name ?? "";
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === "";
}

/**
 * Fills the account and category an entry left out. "午餐 150" names neither, and
 * rejecting it for that made the most ordinary sentence unusable. A filled
 * value is never listed as explicit, so the card marks it as a guess.
 */
export function withCaptureDefaults(
  input: AiSuggestionInput,
  defaults: Readonly<{ account?: string; categories: readonly string[] }>,
): AiSuggestionInput {
  if (!defaults.account) return input;
  const next: AiSuggestionInput = { ...input, explicit: Array.isArray(input.explicit) ? input.explicit : [] };
  if (isBlank(next.account)) next.account = defaults.account;
  if (isBlank(next.category) && next.kind !== "transfer") {
    const fallback = next.kind === "income" ? FALLBACK_INCOME_CATEGORY : FALLBACK_EXPENSE_CATEGORY;
    if (defaults.categories.includes(fallback)) next.category = fallback;
  }
  return next;
}

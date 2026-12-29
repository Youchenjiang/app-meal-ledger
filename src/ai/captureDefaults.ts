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

const USUAL_DAYS = 60;
const USUAL_LIMIT = 4;

export type UsualEntry = Readonly<{
  name: string;
  category: string;
  amount: string;
  currency: string;
  input: AiSuggestionInput;
}>;

/**
 * What the user keeps buying: expenses with the same name on two or more days of
 * the last 60, the most frequent first. Each carries the last price, shop, and
 * account, so an ordinary coffee is a tap instead of a sentence. Fees and
 * recurring entries stay out, because the app writes those itself.
 */
export function usualEntries(
  records: readonly LocalLedgerRecord[],
  accounts: ReadonlyArray<{ id: string; name: string }>,
  today: string,
): UsualEntry[] {
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - USUAL_DAYS);
  const sinceDate = since.toISOString().slice(0, 10);
  const groups = new Map<string, { last: LocalLedgerRecord; days: Set<string> }>();
  for (const record of newestFirst(records)) {
    if (record.kind !== "expense" || record.linkedRecordId || record.recurrenceChoice !== "current-cycle-only") continue;
    if (record.localDate < sinceDate || record.localDate > today) continue;
    const name = usualName(record);
    if (!name) continue;
    const group = groups.get(name.toLocaleLowerCase());
    if (!group) {
      groups.set(name.toLocaleLowerCase(), { last: record, days: new Set([record.localDate]) });
      continue;
    }
    group.days.add(record.localDate);
    if (record.localDate > group.last.localDate) group.last = record;
  }
  return [...groups.values()]
    .filter(({ last, days }) => days.size >= 2 && accounts.some((account) => account.id === last.accountId))
    .sort((a, b) => b.days.size - a.days.size || b.last.localDate.localeCompare(a.last.localDate))
    .slice(0, USUAL_LIMIT)
    .map(({ last }) => ({
      name: usualName(last),
      category: last.category,
      amount: last.amount,
      currency: last.currency,
      input: {
        kind: "expense",
        account: accounts.find((account) => account.id === last.accountId)?.name,
        category: last.category,
        counterparty: last.counterpartyMissing ? "" : last.counterparty,
        itemName: last.itemNameMissing ? "" : last.itemName,
        amount: last.amount,
        currency: last.currency,
      },
    }));
}

function usualName(record: LocalLedgerRecord): string {
  return (record.itemNameMissing ? "" : record.itemName.trim()) || (record.counterpartyMissing ? "" : record.counterparty.trim());
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

/**
 * Fills the account and category an entry left out. "午餐 150" names neither, and
 * rejecting it for that made the most ordinary sentence unusable. A filled
 * value is never listed as explicit, so the card marks it as a guess.
 */
export function withCaptureDefaults(
  input: AiSuggestionInput,
  defaults: Readonly<{ account?: string; accounts?: ReadonlyArray<{ name: string }>; categories: readonly string[] }>,
): AiSuggestionInput {
  if (!defaults.account) return input;
  const next: AiSuggestionInput = { ...input, explicit: Array.isArray(input.explicit) ? input.explicit : [] };
  if (isBlank(next.account)) {
    // Money cannot move from an account to itself: after a ride paid with 悠遊卡,
    // 儲值悠遊卡 comes from another account.
    next.account = next.kind === "transfer" && next.transferAccount === defaults.account
      ? defaults.accounts?.find(({ name }) => name !== next.transferAccount)?.name ?? defaults.account
      : defaults.account;
  }
  if (isBlank(next.category) && next.kind !== "transfer") {
    const fallback = next.kind === "income" ? FALLBACK_INCOME_CATEGORY : FALLBACK_EXPENSE_CATEGORY;
    if (defaults.categories.includes(fallback)) next.category = fallback;
  }
  return next;
}

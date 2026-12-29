import { walletIn } from "../statements/wallets";
import type { TransactionDraft } from "../appShell/drafts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { AiDraftSuggestion } from "./parse";

export type RecordedEntry = Pick<LocalLedgerRecord, "id" | "kind" | "recordState" | "localDate" | "amount" | "currency" | "counterparty" | "counterpartyMissing" | "itemName" | "itemNameMissing">;

const DAY_MS = 86_400_000;

function daysApart(left: string, right: string): number {
  return Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / DAY_MS;
}

const same = (left: string, right: string) => Boolean(left) && left.toLocaleLowerCase() === right.toLocaleLowerCase();

function sameWords(draft: TransactionDraft, entry: { counterparty: string; counterpartyMissing?: boolean; itemName: string; itemNameMissing?: boolean }): boolean {
  return (!draft.counterpartyMissing && !entry.counterpartyMissing && same(draft.counterparty, entry.counterparty))
    || (!draft.itemNameMissing && !entry.itemNameMissing && same(draft.itemName, entry.itemName));
}

/**
 * The ledger entry that a waiting one seems to repeat. A bank text arrives for
 * a purchase that may have been written down by hand, under any name, so the
 * amount and a day's difference are enough. What the user says themselves must
 * also name the same shop or item: two different things can cost the same.
 */
export function alreadyRecorded<T extends RecordedEntry>({ draft, input }: AiDraftSuggestion, records: readonly T[]): T | null {
  if (!draft || !["expense", "income", "refund"].includes(draft.kind)) return null;
  const fromMessage = input.fromMessage === true;
  const matches = records.filter((record) => record.recordState !== "voided"
    && record.kind === draft.kind
    && record.currency === draft.currency
    && Number(record.amount) === Number(draft.amount)
    && daysApart(record.localDate, draft.date) <= (fromMessage ? 1 : 0)
    // A wallet payment from a statement has no name of its own to compare.
    && (fromMessage || sameWords(draft, record) || Boolean(walletIn(record.counterparty))));
  return matches.find((record) => sameWords(draft, record)) ?? matches[0] ?? null;
}

/** Whether an earlier waiting entry came from the same bank text, pasted twice. */
export function pastedTwice(suggestion: AiDraftSuggestion, waiting: readonly AiDraftSuggestion[]): boolean {
  const { draft, input } = suggestion;
  if (!draft || input.fromMessage !== true) return false;
  return waiting.slice(0, waiting.indexOf(suggestion)).some((other) => other.input.fromMessage === true
    && other.draft?.date === draft.date && other.draft.amount === draft.amount && other.draft.counterparty === draft.counterparty);
}

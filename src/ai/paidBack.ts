import { ledgerDateKey } from "../manualLedger/ledgerGroups";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { leftToRefund } from "../manualLedger/refunds";
import type { AiDraftSuggestion } from "./parse";

const BACK = /[還退]|(?:錢$)/u;
const LOOK_BACK_DAYS = 120;
const DAY_MS = 86_400_000;

/**
 * The expense that money coming back belongs to: 小明還我 180 after a lunch with
 * 小明. `sure` is false when it could as well be another one, and then the user
 * is only offered the link.
 */
export function expensePaidBack({ draft, input }: AiDraftSuggestion, records: readonly LocalLedgerRecord[]): { expense: LocalLedgerRecord; sure: boolean } | null {
  if (!draft || input.kind !== "income" || draft.counterpartyMissing || typeof input.itemName !== "string" || !BACK.test(input.itemName)) return null;
  const who = draft.counterparty.toLocaleLowerCase();
  const amount = Number(draft.amount);
  const day = Date.parse(`${draft.date}T00:00:00Z`);
  const possible = records.filter((record) => {
    if (record.kind !== "expense" || record.recordState === "voided" || record.linkedRecordId || record.currency !== draft.currency) return false;
    const age = (day - Date.parse(`${ledgerDateKey(record)}T00:00:00Z`)) / DAY_MS;
    const named = record.counterparty.toLocaleLowerCase() === who || (record.note ?? "").toLocaleLowerCase().includes(who);
    return named && age >= 0 && age <= LOOK_BACK_DAYS && leftToRefund(record, records) >= amount;
  });
  possible.sort((a, b) => ledgerDateKey(b).localeCompare(ledgerDateKey(a)));
  const expected = possible.find(({ note }) => note?.includes("還") && note.match(/\d+(?:\.\d+)?/gu)?.some((said) => Number(said) === amount))
    ?? possible.find((record) => leftToRefund(record, records) === amount);
  const expense = expected ?? possible[0];
  return expense ? { expense, sure: Boolean(expected) || possible.length === 1 } : null;
}

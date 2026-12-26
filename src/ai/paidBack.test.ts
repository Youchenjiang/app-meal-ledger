import { describe, expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { expensePaidBack } from "./paidBack";
import type { AiDraftSuggestion } from "./parse";

const expense = (id: string, patch: Partial<LocalLedgerRecord> = {}) => ({ id, kind: "expense", recordState: "active", localDate: "2026-12-20", amount: "360", currency: "TWD", counterparty: "阿明", itemName: "牛肉麵", note: "", ...patch }) as LocalLedgerRecord;
const back = (amount: string, patch = {}) => ({ id: "s", ok: true, issues: [], input: { kind: "income", itemName: "還錢", ...patch }, draft: { date: "2026-12-26", amount, currency: "TWD", counterparty: "阿明", counterpartyMissing: false } }) as unknown as AiDraftSuggestion;
const found = (suggestion: AiDraftSuggestion, records: LocalLedgerRecord[]) => { const match = expensePaidBack(suggestion, records); return match && [match.expense.id, match.sure]; };

describe("expensePaidBack", () => {
  test("finds the one the note or the price speaks of", () => {
    const records = [expense("a", { note: "他之後要還我 180" }), expense("b", { localDate: "2026-12-24", amount: "500" }), expense("c", { amount: "90" })];
    expect(found(back("180"), records)).toEqual(["a", true]);
    expect(found(back("90"), records)).toEqual(["c", true]);
    expect(found(back("100"), records)).toEqual(["b", false]);
  });

  test("leaves alone income, other people, old, voided, cheaper and already returned expenses", () => {
    expect(found(back("180", { itemName: "薪水" }), [expense("a")])).toBeNull();
    expect(found(back("180"), [expense("a", { counterparty: "小美" })])).toBeNull();
    expect(found(back("180"), [expense("a", { localDate: "2026-06-01" }), expense("b", { recordState: "voided" }), expense("c", { amount: "100" }), expense("d", { localDate: "2026-12-27" })])).toBeNull();
    expect(found(back("180"), [expense("a"), expense("r", { kind: "refund", amount: "300", refundLinkedRecordIds: ["a"] })])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { LocalAccount } from "../manualLedger/accounts";
import { updateOfficialRecord, voidOfficialRecord, type LocalLedgerRecord } from "../manualLedger/records";
import type { Purchase } from "./bridge";
import { isWaiting, nameWaiting, recordIdOf, takeOver, takenBy, type TakeOver } from "./takeOver";

const NOW = "2026-12-30T04:06:00.000Z";
const card: LocalAccount = { id: "card", name: "郵局 VISA", currency: "TWD" };
const categories = ["日用", "午餐", "飲食", "其他"];

const purchase = (over: Partial<Purchase> = {}): Purchase => ({
  id: "p1", source: "sms", amount: "249", foreign: "", shop: "", date: "2026-12-30", at: Date.parse(NOW),
  state: "waiting", answer: "", remembered: false, sameAs: "", rev: 1, taken: 0, ...over,
});
const run = (purchases: Purchase[], records: LocalLedgerRecord[] = [], more: Partial<Parameters<typeof takeOver>[1]> = {}): TakeOver =>
  takeOver(purchases, { records, accounts: [card], account: card, categories, userId: "local-user", now: NOW, ...more });
const applied = (result: TakeOver, records: LocalLedgerRecord[]) =>
  [...records.map((record) => result.updated.find(({ id }) => id === record.id) ?? record), ...result.created];

describe("takeOver", () => {
  it("records a purchase at once and marks what is missing", () => {
    const { created } = run([purchase()]);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ id: recordIdOf("p1"), kind: "expense", amount: "249", accountId: "card", localDate: "2026-12-30", itemNameMissing: true });
    expect(isWaiting(created[0])).toBe(true);
  });

  it("does not record it twice, and tells the phone only what the ledger holds", () => {
    const item = purchase();
    expect(takenBy([item], [])).toEqual([]);
    const { created } = run([item]);
    expect(run([item], created).created).toEqual([]);
    expect(takenBy([item], created)).toEqual([{ id: "p1", rev: 1 }]);
  });

  it("records an answered one with its name, and no mark", () => {
    const { created } = run([purchase({ state: "filled", answer: "午餐便當" })]);
    expect(created[0]).toMatchObject({ itemName: "午餐便當", itemNameMissing: false, category: "午餐" });
    expect(isWaiting(created[0])).toBe(false);
  });

  it("fills in an answer given in the notification after it was recorded", () => {
    const { created } = run([purchase()]);
    const answered = purchase({ state: "filled", answer: "午餐", rev: 2, taken: 1 });
    expect(takenBy([answered], created)).toEqual([]);
    const after = applied(run([answered], created), created);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ itemName: "午餐", amount: "249", category: "午餐" });
    expect(isWaiting(after[0])).toBe(false);
    expect(takenBy([answered], after)).toEqual([{ id: "p1", rev: 2 }]);
  });

  it("lets a name given in the ledger win, and passes it on", () => {
    const { created } = run([purchase({ shop: "全聯" })]);
    const { record } = nameWaiting(created[0], "衛生紙", categories, created, NOW);
    const result = run([purchase({ shop: "全聯", taken: 1 })], [record]);
    expect(result.updated).toEqual([]);
    expect(result.settled).toEqual([{ id: "p1", state: "filled", answer: "衛生紙", shop: "全聯" }]);
  });

  it("drops the mark when the entry was named in its editor", () => {
    const { created } = run([purchase()]);
    const { record } = updateOfficialRecord(created[0], { itemName: "書" }, NOW);
    expect(isWaiting(applied(run([purchase({ taken: 1 })], [record]), [record])[0])).toBe(false);
  });

  it("does not bring back what the user voided or deleted", () => {
    const { created } = run([purchase()]);
    const { record } = voidOfficialRecord(created[0], NOW);
    const voided = run([purchase({ taken: 1 })], [record]);
    expect(voided.created).toEqual([]);
    expect(voided.settled).toEqual([{ id: "p1", state: "removed" }]);
    const deleted = run([purchase({ taken: 1 })], []);
    expect(deleted.created).toEqual([]);
    expect(deleted.settled).toEqual([{ id: "p1", state: "removed" }]);
  });

  it("leaves one that may be a repeat out of the ledger", () => {
    expect(run([purchase({ state: "unsure", sameAs: "p0" })])).toEqual({ created: [], updated: [], auditEvents: [], settled: [], alike: [] });
  });

  it("asks before recording what the user already wrote down", () => {
    const [byHand] = run([purchase({ id: "x", state: "filled", answer: "午餐" })]).created.map((record) => ({ ...record, id: "record-manual" }));
    const result = run([purchase()], [byHand]);
    expect(result.created).toEqual([]);
    expect(result.alike).toHaveLength(1);
    expect(run([purchase()], [byHand], { apart: new Set(["p1"]) }).created).toHaveLength(1);
    // Another name is another purchase, and so is another amount.
    expect(run([purchase({ state: "filled", answer: "書" })], [byHand]).created).toHaveLength(1);
    expect(run([purchase({ amount: "250" })], [byHand]).created).toHaveLength(1);
  });

  it("waits for an account and for a local price", () => {
    expect(run([purchase()], [], { account: undefined }).created).toEqual([]);
    expect(run([purchase({ amount: "", foreign: "USD 12.5" })]).created).toEqual([]);
    expect(run([purchase({ amount: "400", foreign: "USD 12.5" })]).created[0]).toMatchObject({ amount: "400", note: "USD 12.5" });
  });

  it("takes the mark off when the user leaves it without a name", () => {
    const { created } = run([purchase()]);
    const after = applied(run([purchase({ state: "left", rev: 2, taken: 2 })], created), created);
    expect(isWaiting(after[0])).toBe(false);
    expect(after[0].itemNameMissing).toBe(true);
  });
});

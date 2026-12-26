import { describe, expect, it } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { choicesFor, earlierStarts, findRecorded, importRowFor, openingFor } from "./choices";
import type { StatementEntry } from "./readStatement";

const entry = (id: number, patch: Partial<StatementEntry> = {}): StatementEntry => ({ id, date: "2026-11-10", amount: "95", direction: "out", purpose: "purchase", party: "街角咖啡", summary: "金融卡消費", detail: "", ...patch });
const record = (id: string, patch: Partial<LocalLedgerRecord> = {}) => ({ id, kind: "expense", recordState: "active", localDate: "2026-11-10", amount: "95", currency: "TWD", counterparty: "咖啡", itemName: "", accountName: "錢包", category: "早餐", ...patch }) as LocalLedgerRecord;
const accounts = [{ id: "a", name: "郵局", currency: "TWD" }, { id: "b", name: "錢包", currency: "TWD" }] as never;
const base = { records: [], accounts, account: { name: "郵局", currency: "TWD" }, categories: ["交通", "日用", "早餐", "其他", "其他收入", "手續費"], history: [], today: "2026-12-26" };

describe("findRecorded", () => {
  const ids = (entries: StatementEntry[], records: LocalLedgerRecord[]) => [...findRecorded(entries, records, "TWD")].map(([id, { id: found }]) => [id, found]);

  it("finds a purchase that the bank booked some days later, on any account", () => {
    expect(ids([entry(0)], [record("r", { localDate: "2026-11-06" })])).toEqual([[0, "r"]]);
    expect(ids([entry(0)], [record("r", { localDate: "2026-11-01" })])).toEqual([]);
    expect(ids([entry(0)], [record("r", { localDate: "2026-11-14" })])).toEqual([]);
  });

  it("lets one entry answer for one row, the closest one", () => {
    expect(ids([entry(0, { date: "2026-11-09" }), entry(1), entry(2, { date: "2026-11-11" })], [record("r")])).toEqual([[1, "r"]]);
  });

  it("keeps the same price at the same shop on the next statement, but not a day this one covers too", () => {
    const paid = (patch: Partial<LocalLedgerRecord>) => record("r", { sourceLabel: "statement", accountName: "郵局", counterparty: "街口支付", ...patch });
    const recorded = (paidBefore: LocalLedgerRecord, account = "郵局") => choicesFor({ ...base, account: { name: account, currency: "TWD" }, records: [paidBefore], entries: [entry(0, { date: "2026-12-01", party: "街口支付扣款" }), entry(1, { date: "2026-12-20", amount: "7" })] })[0].recorded?.id;
    expect(recorded(paid({ localDate: "2026-11-29" }))).toBeUndefined();
    // Written by hand, from another account, or on a day of this statement.
    expect(recorded(paid({ localDate: "2026-11-29", sourceLabel: "ai" }))).toBe("r");
    expect(recorded(paid({ localDate: "2026-11-29" }), "台新銀行")).toBe("r");
    expect(recorded(paid({ localDate: "2026-12-01" }))).toBe("r");
    expect(recorded(paid({ localDate: "2026-12-02" }))).toBe("r");
  });

  it("ignores deleted entries, other amounts, other currencies, and money that went the other way", () => {
    expect(ids([entry(0)], [record("a", { recordState: "voided" }), record("b", { amount: "96" }), record("c", { currency: "USD" }), record("d", { kind: "income" })])).toEqual([]);
  });
});

describe("what goes into the ledger", () => {
  const rowOf = (patch: Partial<StatementEntry>, more = {}) => {
    const [choice] = choicesFor({ ...base, ...more, entries: [entry(0, patch)] });
    return importRowFor(choice, choice.category, base.account, (accounts as { name: string }[])[1] as never);
  };

  it("keeps the shop, and leaves the item empty when the bank only says how it was paid", () => {
    expect(rowOf({ party: "全聯福利中心板橋店" })).toMatchObject({ kind: "expense", merchant: "全聯福利中心", item_name: "", category: "日用", account: "郵局", amount: "95" });
    expect(rowOf({ party: "", summary: "手續費" })).toMatchObject({ merchant: "", item_name: "手續費", category: "手續費" });
  });

  it("uses the category the shop had last time", () => {
    expect(rowOf({}, { history: [{ itemName: "拿鐵", counterparty: "街角咖啡", category: "早餐" }] })).toMatchObject({ category: "早餐" });
  });

  it("moves a withdrawal to the cash account, and never counts it as spending", () => {
    expect(rowOf({ purpose: "withdrawal", party: "ATM", amount: "3000" })).toMatchObject({ kind: "transfer", account: "郵局", target_account: "錢包", target_amount: "3000" });
    const [choice] = choicesFor({ ...base, accounts: [accounts[0]] as never, entries: [entry(0, { purpose: "withdrawal" })] });
    expect(choice.kind).toBeNull();
  });

  it("writes money that came in as income", () => {
    expect(rowOf({ direction: "in", purpose: "refund", party: "某商店" })).toMatchObject({ kind: "income", source: "某商店", category: "其他收入" });
  });
});

describe("openingFor", () => {
  const account = { id: "a", name: "郵局", currency: "TWD" };
  const own = (id: string, patch: Partial<LocalLedgerRecord>) => record(id, { accountId: "a", accountName: "郵局", ...patch });
  const reading = { closing: { date: "2026-11-20", balance: 8400 }, entries: [entry(0, { date: "2026-11-02" }), entry(1)] };

  it("fills in what the account held before the statement", () => {
    // What was spent after the statement is not on it.
    const records = [own("r", { amount: "600" }), own("later", { localDate: "2026-12-01", amount: "50" })];
    expect(openingFor(reading, account, records)).toMatchObject({ kind: "fund-addition", date: "2026-11-02", amount: "9000", account: "郵局" });
  });

  it("offers nothing when the account has a start, is not short, or the statement is unsure", () => {
    expect(openingFor(reading, account, [own("o", { kind: "fund-addition", counterparty: "Initial funds", amount: "10" })])).toBeNull();
    expect(openingFor(reading, account, [own("i", { kind: "income", amount: "9000" })])).toBeNull();
    expect(openingFor({ ...reading, closing: null }, account, [])).toBeNull();
  });
});

describe("earlierStarts", () => {
  const start = record("start", { kind: "fund-addition", counterparty: "Initial funds", accountId: "a", localDate: "2026-12-26", amount: "12000" });
  const saved = (id: string, patch: Partial<LocalLedgerRecord>) => record(`record-${id}`, { accountId: "a", ...patch });
  const move = (records: LocalLedgerRecord[], ids = ["1", "2", "3"]) => earlierStarts(ids, accounts, records).map(({ recordId, to }) => ({ recordId, ...to }));

  it("moves the start to before older entries, so today's balance stays", () => {
    const records = [start, saved("1", { localDate: "2026-11-03", amount: "350" }), saved("2", { localDate: "2026-11-05" }), saved("3", { localDate: "2026-12-27", amount: "60" }), record("record-4", { accountId: "a", localDate: "2026-11-01" })];
    expect(move(records)).toEqual([{ recordId: "start", localDate: "2026-11-03", amount: "12445" }]);
  });

  it("offers nothing without older entries, without a start, or when the start would be below zero", () => {
    expect(move([start, saved("1", { localDate: "2026-12-26" })])).toEqual([]);
    expect(move([saved("1", { localDate: "2026-11-03" })])).toEqual([]);
    expect(move([start, saved("1", { localDate: "2026-11-03", kind: "income", amount: "50000" })])).toEqual([]);
  });
});

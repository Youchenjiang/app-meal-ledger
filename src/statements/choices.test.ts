import { describe, expect, it } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { choicesFor, findRecorded, importRowFor, openingFor, withOther } from "./choices";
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
    return importRowFor(choice, choice.category, base.account);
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

  it("moves a card bill and a top-up to the user's own card, and leaves the rest as spending", () => {
    const own = [...accounts as never[], { id: "c", name: "玉山信用卡", currency: "TWD" }, { id: "d", name: "悠遊卡", currency: "TWD" }] as never;
    const to = (patch: Partial<StatementEntry>, more = own) => { const row = rowOf(patch, { accounts: more }); return [row?.kind, row?.target_account]; };
    expect(to({ purpose: "transfer", party: "", summary: "信用卡款" })).toEqual(["transfer", "玉山信用卡"]);
    expect(to({ party: "悠遊卡自動加值", summary: "" })).toEqual(["transfer", "悠遊卡"]);
    expect(to({ party: "悠遊卡自動加值", summary: "" }, accounts)).toEqual(["expense", undefined]);
    expect(to({ purpose: "transfer", party: "", summary: "信用卡款" }, accounts)).toEqual(["expense", undefined]);
    expect(to({ party: "台北捷運", summary: "悠遊卡扣款" })).toEqual(["expense", undefined]);
  });

  it("lets the user say which of their accounts the money came from or went to", () => {
    const [choice] = choicesFor({ ...base, entries: [entry(0, { direction: "in", purpose: "transfer", party: "", summary: "轉帳存入", amount: "5000" })] });
    expect(choice).toMatchObject({ kind: "income", other: "" });
    expect(importRowFor(withOther(choice, "錢包"), "", base.account)).toMatchObject({ kind: "transfer", account: "錢包", target_account: "郵局", amount: "5000", target_amount: "5000" });
    expect(withOther(withOther(choice, "錢包"), "")).toMatchObject({ kind: "income" });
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

it("takes what a row says about how it was paid for no thing that was bought", () => {
  const itemOf = (summary: string) => importRowFor(choicesFor({ ...base, entries: [entry(0, { summary })] })[0], "其他", base.account)?.item_name;
  for (const summary of ["金融卡消費", "VISA 消費", "國外刷卡", "轉帳支取", "跨行轉帳"]) expect(itemOf(summary), summary).toBe("");
  for (const summary of ["手續費", "電費", "悠遊卡加值"]) expect(itemOf(summary), summary).toBe(summary);
});

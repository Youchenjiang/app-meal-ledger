import { expect, test } from "vitest";
import type { LocalLedgerRecord } from "./records";
import { searchRecords } from "./search";

const record = (id: string, patch: Partial<LocalLedgerRecord>) => ({
  id, kind: "expense", recordState: "active", localDate: "2026-12-20", periodStart: "", periodEnd: "", amount: "100", currency: "TWD", destinationAmount: "",
  category: "日用", counterparty: "", itemName: "", accountName: "現金", transferAccountName: "", reason: "", note: "", tags: [], ...patch,
}) as unknown as LocalLedgerRecord;

const records = [
  record("milk", { counterparty: "全聯", itemName: "牛奶", amount: "89" }),
  record("rice", { counterparty: "全聯", itemName: "米", amount: "1280", localDate: "2026-12-25" }),
  record("move", { kind: "transfer", accountName: "臺灣銀行", transferAccountName: "郵局", category: "", amount: "5000", localDate: "2026-11-03" }),
  record("trip", { itemName: "Uber Eats 晚餐", note: "跟小美", amount: "128", localDate: "2026-11-20" }),
];

test.each([
  ["全聯 牛奶", ["milk"]],
  ["牛奶　全聯", ["milk"]],
  ["1280", ["rice"]],
  ["$1,280", ["rice"]],
  ["128", ["trip"]],
  ["12/25", ["rice"]],
  ["昨天", ["rice"]],
  ["11月", ["move", "trip"]],
  ["11月 小美", ["trip"]],
  ["台灣銀行", ["move"]],
  ["郵局", ["move"]],
  ["uber eats", ["trip"]],
  ["沒有的", []],
  ["  ", ["milk", "rice", "move", "trip"]],
])("finds entries by name, amount and day: %s", (query, expected) => {
  expect(searchRecords(records, query, "2026-12-26").map(({ id }) => id)).toEqual(expected);
});

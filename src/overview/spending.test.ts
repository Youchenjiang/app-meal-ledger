import { describe, expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { spentMonthBefore, summarizeSpending } from "./spending";

const today = "2026-12-26";

function record(patch: Partial<LocalLedgerRecord>): LocalLedgerRecord {
  return { kind: "expense", recordState: "active", localDate: today, periodStart: "", periodEnd: "", amount: "100", currency: "TWD", category: "午餐", ...patch } as LocalLedgerRecord;
}

function summarize(...records: Array<Partial<LocalLedgerRecord>>) {
  return summarizeSpending(records.map(record), today, "未分類");
}

describe("summarizeSpending", () => {
  test("separates today from the rest of the month and skips other months", () => {
    const [summary] = summarize({ amount: "180" }, { amount: "80", localDate: "2026-12-01" }, { amount: "999", localDate: "2026-11-30" });
    expect(summary.today).toEqual({ spent: 180, count: 1 });
    expect(summary.month).toEqual({ spent: 260, income: 0, count: 2 });
  });

  test("looks back at another month while today stays today", () => {
    const records = [{ amount: "180" }, { amount: "999", localDate: "2026-11-30" }].map(record);
    const [summary] = summarizeSpending(records, today, "未分類", "2026-11");
    expect(summary.month).toEqual({ spent: 999, income: 0, count: 1 });
    expect(summary.today.count).toBe(0);
  });

  test("refunds lower spending; voided entries and transfers do not count", () => {
    const [summary] = summarize({ amount: "300" }, { kind: "refund", amount: "100" }, { recordState: "voided" }, { kind: "transfer", amount: "5000" }, { kind: "fund-addition", amount: "5000" });
    expect(summary.month).toEqual({ spent: 200, income: 0, count: 2 });
  });

  test("income is its own figure", () => {
    const [summary] = summarize({ kind: "income", amount: "52000", category: "薪資" }, { amount: "100" });
    expect(summary.month).toMatchObject({ spent: 100, income: 52000 });
    expect(summary.categories.map(({ category }) => category)).toEqual(["午餐"]);
  });

  test("ranks categories by amount with their share", () => {
    const [summary] = summarize({ amount: "100" }, { category: "交通", amount: "300" }, { category: "", amount: "100" });
    expect(summary.categories).toEqual([
      { category: "交通", amount: 300, share: 0.6 },
      { category: "午餐", amount: 100, share: 0.2 },
      { category: "未分類", amount: 100, share: 0.2 },
    ]);
  });

  test("never adds currencies together, and leads with the busiest", () => {
    const summaries = summarize({ currency: "USD", amount: "9.99" }, { amount: "100" }, { amount: "50" });
    expect(summaries.map(({ currency, month }) => [currency, month.spent])).toEqual([["TWD", 150], ["USD", 9.99]]);
  });

  test("a period entry counts in the month it starts", () => {
    const [summary] = summarize({ kind: "unresolved-expense", localDate: "", periodStart: "2026-12-01", periodEnd: "2026-12-31", amount: "700" });
    expect(summary.month.spent).toBe(700);
    expect(summary.today.count).toBe(0);
  });
});

describe("spentMonthBefore", () => {
  const before = (month: string, ...records: Array<Partial<LocalLedgerRecord>>) => spentMonthBefore(records.map(record), today, month, "TWD");

  test("compares a running month up to the same day, and a past one as a whole", () => {
    const november = [{ localDate: "2026-11-03", amount: "100" }, { localDate: "2026-11-26", amount: "50" }, { localDate: "2026-11-27", amount: "7" }, { localDate: "2026-11-05", kind: "refund" as const, amount: "20" }];
    expect(before("2026-12", ...november)).toBe(130);
    expect(before("2027-01", ...november, { localDate: "2026-12-31", amount: "9" })).toBe(9);
    expect(spentMonthBefore([...november, { localDate: "2026-10-01" }].map(record), today, "2026-11", "TWD")).toBe(100);
  });

  test("says nothing about a month that was not written down from its start", () => {
    expect(before("2026-12", { localDate: "2026-11-20" })).toBeNull();
    expect(before("2026-12", { localDate: "2026-10-20" })).toBeNull();
    expect(before("2026-12", { localDate: "2026-11-02", currency: "USD" }, { localDate: "2026-11-02", recordState: "voided" })).toBeNull();
  });
});

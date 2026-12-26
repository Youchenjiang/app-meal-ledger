import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { BudgetNote } from "./BudgetNote";
import { billsToCome, budgetFrom, budgetLeft, readBudget, writeBudget } from "./budget";
import { SpendingOverview } from "./SpendingOverview";

const record = (id: number, patch: Partial<LocalLedgerRecord>) => ({
  id: String(id), kind: "expense", recordState: "active", localDate: "2026-12-20", periodStart: "", periodEnd: "", amount: "100", currency: "TWD",
  category: "午餐", counterparty: "", itemName: "", accountName: "錢包", createdAt: "2026-12-20T00:00:00Z", ...patch,
}) as LocalLedgerRecord;
const show = (records: LocalLedgerRecord[]) => render(<LanguageProvider><SpendingOverview records={records} today="2026-12-26" currency="TWD" onOpenLedger={vi.fn()} /></LanguageProvider>);

beforeEach(() => window.localStorage.clear());

test("counts what is left, and spreads it over the days still to come", () => {
  const budget = { amount: "10000", currency: "TWD" };
  expect(budgetLeft(budget, 4000, "2026-12-26")).toEqual({ left: 6000, days: 6, perDay: 1000, short: 0, used: 0.4 });
  expect(budgetLeft(budget, 9999, "2026-12-31")).toMatchObject({ left: 1, days: 1, perDay: 1 });
  expect(budgetLeft(budget, 12500, "2026-02-10")).toEqual({ left: -2500, days: 19, perDay: 0, short: 0, used: 1 });
  expect(budgetLeft(budget, -300, "2028-02-29")).toMatchObject({ left: 10300, days: 1, used: 0 });
  expect(budgetLeft({ amount: "10.5", currency: "USD" }, 0.25, "2026-12-30")).toMatchObject({ left: 10.25, perDay: 5.12 });
});

test("takes only an amount above zero, and survives a broken store", () => {
  expect(budgetFrom("20,000", "TWD")).toEqual({ amount: "20000", currency: "TWD" });
  for (const typed of ["", "0", "-5", "兩萬", "10.5"]) expect(budgetFrom(typed, "TWD")).toBeNull();
  window.localStorage.setItem("mealledger.settings.monthly-budget", "{oops");
  expect(readBudget()).toBeNull();
});

test("sets, changes and removes the budget on the overview", async () => {
  const user = userEvent.setup();
  show([record(1, { amount: "4000" }), record(2, { kind: "refund", amount: "1000" }), record(3, { localDate: "2026-11-02", amount: "8000" }), record(4, { localDate: "2026-11-30", amount: "700" })]);

  await user.click(screen.getByRole("button", { name: "設每月預算" }));
  expect(screen.getByText("上個月花了 $8,700。")).toBeInTheDocument();
  await user.type(screen.getByLabelText("一個月想花多少？"), "零{Enter}");
  expect(screen.getByRole("alert")).toHaveTextContent("請填大於 0 的金額");
  await user.clear(screen.getByLabelText("一個月想花多少？"));
  await user.type(screen.getByLabelText("一個月想花多少？"), "9000{Enter}");
  expect(screen.getByText("這個月還剩")).toBeInTheDocument();
  expect(screen.getByText("$6,000")).toBeInTheDocument();
  expect(screen.getByText("預算 $9,000 · 還有 6 天，平均一天 $1,000")).toBeInTheDocument();

  // Another month was not planned with today's figure.
  await user.click(screen.getByRole("button", { name: "上個月" }));
  expect(screen.queryByText("這個月還剩")).toBeNull();
  await user.click(screen.getByRole("button", { name: "下個月" }));

  await user.click(screen.getByRole("button", { name: "改每月預算" }));
  await user.clear(screen.getByLabelText("一個月想花多少？"));
  await user.type(screen.getByLabelText("一個月想花多少？"), "2500{Enter}");
  expect(screen.getByText("這個月超過預算")).toBeInTheDocument();
  expect(screen.getByText("$500")).toBeInTheDocument();
  expect(readBudget()).toEqual({ amount: "2500", currency: "TWD" });

  await user.click(screen.getByRole("button", { name: "改每月預算" }));
  await user.click(screen.getByRole("button", { name: "拿掉預算" }));
  expect(screen.getByRole("button", { name: "設每月預算" })).toBeInTheDocument();
  expect(readBudget()).toBeNull();
});

test("sets aside the monthly bills that are not written down yet", () => {
  const bill = (id: number, patch: Partial<LocalLedgerRecord>) => record(id, { localDate: "2026-11-28", recurrenceStatus: "active", repeatNext: "2026-12-28", amount: "1200", ...patch });
  const records = [record(1, { amount: "2000" }), bill(2, {}), bill(3, { repeatNext: "2027-01-05" }), bill(4, { recurrenceStatus: "paused" }), bill(5, { kind: "income" }), bill(6, { currency: "JPY" }), bill(7, { recordState: "voided" })];
  expect(billsToCome(records, "TWD", "2026-12-26")).toBe(1200);
  expect(billsToCome([bill(8, { repeatEvery: "week", repeatNext: "2026-12-16", localDate: "2026-12-09", amount: "100" })], "TWD", "2026-12-14")).toBe(300);
  writeBudget({ amount: "5000", currency: "TWD" });
  show(records);
  expect(screen.getByText("$3,000")).toBeInTheDocument();
  expect(screen.getByText("預算 $5,000 · 還有 6 天，平均一天 $300")).toBeInTheDocument();
  expect(screen.getByText("固定的帳還有 $1,200 沒記，平均裡已經先扣掉")).toBeInTheDocument();
});

test("says so when the bills still to come will not fit in what is left", () => {
  const records = [record(1, { amount: "2000" }), record(2, { localDate: "2026-11-28", recurrenceStatus: "active", repeatNext: "2026-12-28", amount: "12000" })];
  writeBudget({ amount: "8000", currency: "TWD" });
  show(records);
  expect(screen.getByText("固定的帳還有 $12,000 沒記，記下去會超過預算 $6,000")).toBeInTheDocument();
  vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00"), toFake: ["Date"] });
  render(<LanguageProvider><BudgetNote records={records} /></LanguageProvider>);
  vi.useRealTimers();
  expect(screen.getByText("這個月預算還剩 $6,000，不夠付還沒記的固定的帳 $12,000")).toBeInTheDocument();
});

test("holds the budget against its own currency only", () => {
  writeBudget({ amount: "1000", currency: "TWD" });
  show([record(1, { amount: "300" }), record(2, { currency: "JPY", amount: "9000" }), record(3, { currency: "JPY", amount: "9000" })]);
  expect(screen.getByText("$700")).toBeInTheDocument();
});

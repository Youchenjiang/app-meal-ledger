import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { SpendingOverview } from "./SpendingOverview";

const record = (id: number, patch: Partial<LocalLedgerRecord>) => ({
  id: String(id), kind: "expense", recordState: "active", localDate: "2026-12-20", periodStart: "", periodEnd: "", amount: "100", currency: "TWD",
  category: "午餐", counterparty: "", itemName: "", accountName: "錢包", createdAt: "2026-12-20T00:00:00Z", ...patch,
}) as LocalLedgerRecord;

const show = (records: LocalLedgerRecord[]) => render(<LanguageProvider><SpendingOverview records={records} today="2026-12-26" currency="TWD" onOpenLedger={vi.fn()} /></LanguageProvider>);

beforeEach(() => window.localStorage.clear());

test("sets last month beside this one, up to the same day", async () => {
  show([record(1, {}), record(2, { localDate: "2026-11-02", amount: "300" }), record(3, { localDate: "2026-11-30", amount: "40" }), record(4, { localDate: "2026-10-01", amount: "55" })]);
  expect(screen.getByText("上個月到 26 日花了 $300")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "上個月" }));
  expect(screen.getByText("再前一個月花了 $55")).toBeInTheDocument();
});

test("opens the categories that are folded away", async () => {
  show(["一", "二", "三", "四", "五", "六", "七"].map((category, index) => record(index, { category, amount: String(100 - index) })));
  expect(screen.queryByRole("button", { name: "七" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /看其餘 2 類/u }));
  expect(screen.getByRole("button", { name: "七" })).toBeInTheDocument();
});

test("sets the last months side by side, and opens the one that is tapped", async () => {
  show([
    record(1, { amount: "12000" }), record(2, { localDate: "2026-11-02", amount: "6500" }), record(3, { localDate: "2026-11-03", amount: "500", kind: "refund" }),
    record(4, { localDate: "2026-09-10", amount: "300" }), record(5, { localDate: "2026-10-10", amount: "900", recordState: "voided" }), record(6, { localDate: "2026-10-11", amount: "900", currency: "JPY" }),
  ]);
  const months = within(screen.getByRole("region", { name: "這 4 個月花了多少" })).getAllByRole("button");
  expect(months.map((month) => month.getAttribute("aria-label"))).toEqual(["9 月花了 $300", "10 月花了 $0", "11 月花了 $6,000", "這個月花了 $12,000"]);
  expect(months[3]).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(months[2]);
  expect(months[2]).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { name: "11 月" })).toBeInTheDocument();
});

test("one month alone has nothing to be set beside", () => {
  show([record(1, {})]);
  expect(screen.queryByRole("region", { name: /個月花了多少/u })).toBeNull();
});

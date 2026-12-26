import { render, screen } from "@testing-library/react";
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

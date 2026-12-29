import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LanguageProvider } from "../i18n/react";
import { entriesToBackUp } from "../importExport/backupFile";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { BackupReminder } from "./BackupReminder";

const DAY = 24 * 60 * 60 * 1000;
const entries = (count: number, daysAgo: number, status = "local-only") => Array.from({ length: count }, (_, index) => ({
  id: `r${index}`, kind: "expense", recordState: "active", status, localDate: "2026-12-01", amount: "10", currency: "TWD",
  counterparty: "", itemName: "茶", accountName: "現金", category: "飲料", createdAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
})) as unknown as LocalLedgerRecord[];
const show = (records: LocalLedgerRecord[]) => render(<LanguageProvider><BackupReminder records={records} /></LanguageProvider>);

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

test("asks only when enough entries have been on this device alone for days", () => {
  expect(entriesToBackUp(entries(25, 5))).toBe(25);
  expect(entriesToBackUp(entries(25, 1))).toBe(0);
  expect(entriesToBackUp(entries(5, 30))).toBe(0);
  expect(entriesToBackUp(entries(25, 30, "synced"))).toBe(0);
});

test("counts a copy once it was handed over, and not when the sheet was closed", async () => {
  const user = userEvent.setup();
  const share = vi.fn().mockRejectedValueOnce(Object.assign(new Error("closed"), { name: "AbortError" })).mockResolvedValueOnce(undefined);
  Object.assign(navigator, { share, canShare: () => true });
  try {
    show(entries(25, 5));
    await user.click(screen.getByRole("button", { name: "存一份" }));
    expect(screen.getByText(/25 筆記錄只在這台裝置/u)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "存一份" }));
    expect(await screen.findByText(/交出去了/u)).toBeInTheDocument();
    expect(share.mock.calls[1][0].files[0].name).toMatch(/^mealledger-.*\.csv$/u);
    expect(entriesToBackUp(entries(25, 5))).toBe(0);
    expect(entriesToBackUp(entries(25, 5), Date.now() + 20 * DAY)).toBe(0);
    expect(entriesToBackUp(entries(25, -1), Date.now() + 20 * DAY)).toBe(25);
  } finally {
    Object.assign(navigator, { share: undefined, canShare: undefined });
  }
});

test("waits two weeks after being put off", async () => {
  const user = userEvent.setup();
  show(entries(25, 5));
  await user.click(screen.getByRole("button", { name: "兩週後再提醒" }));
  expect(screen.queryByRole("status")).toBeNull();
  expect(entriesToBackUp(entries(25, 5))).toBe(0);
  expect(entriesToBackUp(entries(25, 5), Date.now() + 15 * DAY)).toBe(25);
});

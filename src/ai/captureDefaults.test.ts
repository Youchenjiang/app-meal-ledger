import { describe, expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { usualEntries } from "./captureDefaults";

const accounts = [{ id: "cash", name: "現金" }];
let order = 0;

function bought(localDate: string, overrides: Partial<LocalLedgerRecord> = {}): LocalLedgerRecord {
  order += 1;
  return {
    id: `record-${order}`, kind: "expense", recordState: "active", localDate, createdAt: `2026-12-26T00:00:${String(order).padStart(2, "0")}Z`,
    accountId: "cash", accountName: "現金", amount: "80", currency: "TWD", category: "飲料", counterparty: "", counterpartyMissing: true,
    itemName: "咖啡", itemNameMissing: false, recurrenceChoice: "current-cycle-only", ...overrides,
  } as LocalLedgerRecord;
}

const names = (records: LocalLedgerRecord[]) => usualEntries(records, accounts, "2026-12-26").map((entry) => entry.name);

describe("usualEntries", () => {
  test("offers what was bought on two days or more, the most frequent first, at its last price", () => {
    const records = [
      bought("2026-12-20", { itemName: "便當", category: "午餐", amount: "100" }), bought("2026-12-21", { itemName: "便當", category: "午餐", amount: "110" }),
      // Typed in late: the price that counts is the one of the later day.
      bought("2026-12-24", { amount: "85" }), bought("2026-12-23"), bought("2026-12-22"),
      bought("2026-12-24", { itemName: "雨傘" }),
    ];
    const usual = usualEntries(records, accounts, "2026-12-26");
    expect(usual.map(({ name, amount }) => [name, amount])).toEqual([["咖啡", "85"], ["便當", "110"]]);
    expect(usual[0].input).toMatchObject({ kind: "expense", account: "現金", category: "飲料", amount: "85" });
  });

  test("goes by the shop when an entry has no item", () => {
    const lunch = { itemName: "", itemNameMissing: true, counterparty: "麥當勞", counterpartyMissing: false };
    expect(names([bought("2026-12-24", lunch), bought("2026-12-25", lunch)])).toEqual(["麥當勞"]);
  });

  test("leaves out one busy day, old habits, voided entries, fees, repeats the app writes, and lost accounts", () => {
    const twice = (overrides: Partial<LocalLedgerRecord>) => [bought("2026-12-24", overrides), bought("2026-12-25", overrides)];
    expect(names([bought("2026-12-24"), bought("2026-12-24")])).toEqual([]);
    expect(names([bought("2026-09-01"), bought("2026-09-02")])).toEqual([]);
    expect(names(twice({ recordState: "voided" }))).toEqual([]);
    expect(names(twice({ linkedRecordId: "record-transfer" }))).toEqual([]);
    expect(names(twice({ recurrenceChoice: "auto-record-next-cycle" }))).toEqual([]);
    expect(names(twice({ accountId: "gone" }))).toEqual([]);
  });
});

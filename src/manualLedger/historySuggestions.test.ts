import { expect, test } from "vitest";
import type { DraftForm } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import { suggestFromHistory } from "./historySuggestions";
import type { LocalLedgerRecord } from "./records";

const accounts = [{ id: "cash", name: "現金", currency: "TWD" }, { id: "card", name: "悠遊卡", currency: "TWD" }] as LocalAccount[];
const form = { kind: "expense", account: "現金", currency: "TWD", counterparty: "", itemName: "", category: "", amount: "" } as DraftForm;

let count = 0;
function bought(overrides: Partial<LocalLedgerRecord>): LocalLedgerRecord {
  count += 1;
  return {
    id: `r${count}`, kind: "expense", recordState: "active", localDate: "2026-12-01", createdAt: "2026-12-01T00:00:00Z", accountId: "cash", accountName: "現金",
    counterparty: "全聯", counterpartyMissing: false, itemName: "香蕉", itemNameMissing: false, category: "日用", amount: "50", currency: "TWD", ...overrides,
  } as LocalLedgerRecord;
}

test("offers the latest entry of each kind once, with everything that is still empty", () => {
  const records = [bought({ amount: "40" }), bought({ localDate: "2026-12-20", amount: "55" }), bought({ itemName: "牛奶", accountId: "card", localDate: "2026-12-10" })];
  expect(suggestFromHistory("counterparty", { ...form, counterparty: "全" }, records, accounts).map(({ patch }) => patch)).toEqual([
    { counterparty: "全聯", itemName: "香蕉", category: "日用", amount: "55" },
    { counterparty: "全聯", itemName: "牛奶", category: "日用", account: "悠遊卡", currency: "TWD", amount: "50" },
  ]);
});

test("leaves what was already filled in alone, and has nothing to say once all is", () => {
  const records = [bought({})];
  expect(suggestFromHistory("itemName", { ...form, itemName: "香", amount: "60", category: "早餐" }, records, accounts)[0].patch).toEqual({ itemName: "香蕉", counterparty: "全聯" });
  expect(suggestFromHistory("itemName", { ...form, itemName: "香蕉", counterparty: "全聯", amount: "60", category: "早餐" }, records, accounts)).toEqual([]);
});

test("never offers an unknown name, a deleted entry, or an account no longer used", () => {
  expect(suggestFromHistory("counterparty", { ...form, counterparty: "不詳" }, [bought({ counterparty: "商家不詳", counterpartyMissing: true })], accounts)).toEqual([]);
  expect(suggestFromHistory("counterparty", { ...form, counterparty: "全" }, [bought({ recordState: "voided" })], accounts)).toEqual([]);
  const closed = accounts.map((account) => account.id === "card" ? { ...account, closedAt: "2026-12-01" } : account);
  expect(suggestFromHistory("counterparty", { ...form, counterparty: "全" }, [bought({ accountId: "card" })], closed)[0].patch).toEqual({ counterparty: "全聯", itemName: "香蕉", category: "日用" });
});

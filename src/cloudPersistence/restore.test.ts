import { describe, expect, test } from "vitest";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { CloudRow } from "./contracts";
import { cloudAccountId, cloudRecordId, restoredAccountId } from "./mappers";
import { missingFromDevice, readCloudBackup, type CloudBackup } from "./restore";

const user = "user-1";
const cash: LocalAccount = { id: "cash", name: "現金", currency: "TWD" };
const ids = {
  cash: cloudAccountId(cash.id, user),
  bank: "20000000-0000-4000-8000-000000000002",
  dinner: cloudRecordId("record-dinner", user),
  moved: "30000000-0000-4000-8000-000000000003",
  fee: "30000000-0000-4000-8000-000000000004",
  payback: "30000000-0000-4000-8000-000000000005",
};

function row(id: string, overrides: CloudRow): CloudRow {
  return {
    id, kind: "expense", record_state: "active", local_date: "2026-12-26", time_precision: "day", account_id: ids.cash, amount_minor: 120, currency: "TWD",
    version: 1, idempotency_key: `key-${id}`, created_at: "2026-12-26T01:00:00+00:00", updated_at: "2026-12-26T01:00:00+00:00", ...overrides,
  };
}

const backup: CloudBackup = {
  accounts: [
    { id: ids.cash, name: "現金", currency: "TWD", account_type: "cash", allow_negative_balance: true },
    { id: ids.bank, name: "美金", currency: "USD", account_type: "bank", allow_negative_balance: false },
  ],
  records: [
    row(ids.dinner, { category_id: "c1", merchant_text: "麵店", item_name: "品項不詳", event_id: "e1", version: 3 }),
    row(ids.moved, { kind: "transfer", amount_minor: 3200 }),
    row(ids.fee, { amount_minor: 15, category_id: "c2", merchant_text: "Transfer fee", item_name: "Transfer fee" }),
    row(ids.payback, { kind: "refund", amount_minor: 60, reason: "還錢", merchant_text: "小明", record_state: "voided" }),
  ],
  transfers: [{ ledger_record_id: ids.moved, destination_account_id: ids.bank, destination_amount_minor: 10050, destination_currency: "USD", fee_ledger_record_id: ids.fee }],
  refundLinks: [{ refund_record_id: ids.payback, original_record_id: ids.dinner, refund_subtype: "payback", difference_kind: null }],
  categories: [{ id: "c1", name: "餐飲" }, { id: "c2", name: "手續費" }],
  events: [{ id: "e1", name: "聚餐" }],
  tags: [{ id: "t1", name: "朋友" }],
  recordTags: [{ ledger_record_id: ids.dinner, tag_id: "t1" }],
};

const byId = (records: LocalLedgerRecord[]) => new Map(records.map((record) => [record.id, record]));

describe("bringing the ledger back from the cloud", () => {
  test("an empty device gets the accounts and every entry, linked as before", () => {
    const missing = missingFromDevice(backup, { accounts: [], records: [] }, user);
    const records = byId(missing.records);

    expect(missing.accounts).toEqual([
      { id: restoredAccountId(ids.cash), name: "現金", currency: "TWD", accountType: "cash", allowNegativeBalance: true },
      { id: restoredAccountId(ids.bank), name: "美金", currency: "USD", accountType: "bank", allowNegativeBalance: false },
    ]);
    expect(records.get(ids.dinner)).toMatchObject({ amount: "120", category: "餐飲", counterparty: "麵店", counterpartyMissing: false, itemNameMissing: true, event: "聚餐", tags: ["朋友"], version: 3, restoredVersion: 3, status: "synced", accountName: "現金" });
    expect(records.get(ids.moved)).toMatchObject({ transferAccountName: "美金", transferMode: "cross-currency", destinationAmount: "100.5", destinationCurrency: "USD", feeAccountName: "現金", feeAmount: "15", feeCategory: "手續費" });
    expect(records.get(ids.fee)).toMatchObject({ linkedRecordId: ids.moved });
    expect(records.get(ids.payback)).toMatchObject({ recordState: "voided", refundSubtype: "payback", refundReason: "還錢", reason: "", refundLinkedRecordIds: [ids.dinner] });
    expect(cloudAccountId(missing.accounts[1].id, user)).toBe(ids.bank);
  });

  test("an account no longer in use comes back as such", () => {
    const accounts = backup.accounts.map((account) => account.id === ids.bank ? { ...account, disabled_at: "2026-12-26T01:00:00+00:00" } : account);
    expect(missingFromDevice({ ...backup, accounts }, { accounts: [], records: [] }, user).accounts.map((account) => account.closedAt)).toEqual([undefined, "2026-12-26T01:00:00.000Z"]);
  });

  test("what is already here is neither added again nor changed, and new entries link to it", () => {
    const dinner = { id: "record-dinner", version: 1 } as LocalLedgerRecord;
    const missing = missingFromDevice(backup, { accounts: [cash, { id: "usd", name: "美金", currency: "USD" }], records: [dinner] }, user);
    const records = byId(missing.records);

    expect(missing.accounts).toEqual([]);
    expect([...records.keys()]).toEqual([ids.moved, ids.fee, ids.payback]);
    expect(records.get(ids.moved)).toMatchObject({ accountId: "cash", transferAccountId: "usd" });
    expect(records.get(ids.payback)?.refundLinkedRecordId).toBe("record-dinner");
  });

  test("an entry deleted here for good does not come back while the cloud still has it", () => {
    const missing = missingFromDevice(backup, { accounts: [], records: [] }, user, ["record-dinner"]);
    expect([...byId(missing.records).keys()]).toEqual([ids.moved, ids.fee, ids.payback]);
  });

  test("a table that cannot be read leaves nothing half restored", async () => {
    const reader = {
      rows: (table: string) => Promise.resolve(table === "transfer_details" ? { data: [], error: { message: "offline" } } : { data: [], error: null }),
    };
    expect(await readCloudBackup(reader)).toBeNull();
    expect(await readCloudBackup({ rows: () => Promise.resolve({ data: [], error: null }) })).toMatchObject({ records: [], accounts: [] });
  });
});

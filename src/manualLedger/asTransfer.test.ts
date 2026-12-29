import { describe, expect, test } from "vitest";
import type { LocalAccount } from "./accounts";
import { draftAsTransfer, otherSides } from "./asTransfer";
import type { LocalLedgerRecord } from "./records";

const account = (id: string, name: string, more: Partial<LocalAccount> = {}) => ({ id, name, currency: "TWD", ...more }) as LocalAccount;
const bank = account("bank", "臺灣銀行");
const card = account("card", "台新信用卡");
const accounts = [bank, card, account("usd", "外幣", { currency: "USD" }), account("old", "舊戶頭", { closedAt: "2026-01-01" })];
const entry = (more: Partial<LocalLedgerRecord> = {}) => ({
  id: "r1", kind: "expense", recordState: "active", localDate: "2026-12-05", accountId: "bank", accountName: "臺灣銀行",
  amount: "8800", currency: "TWD", category: "其他", counterparty: "台新", itemName: "卡費", note: "十二月", ...more,
}) as LocalLedgerRecord;

describe("an entry that was a transfer all along", () => {
  test("offers the user's other open accounts in the same currency", () => {
    expect(otherSides(entry(), accounts, []).map(({ id }) => id)).toEqual(["card"]);
    expect(otherSides(entry({ kind: "transfer" }), accounts, [])).toEqual([]);
    expect(otherSides(entry({ linkedRecordId: "t1" }), accounts, [])).toEqual([]);
    expect(otherSides(entry({ accountId: "gone" }), accounts, [])).toEqual([]);
  });

  test("offers nothing for an expense that got money back", () => {
    const refund = entry({ id: "r2", kind: "refund", refundLinkedRecordId: "r1" });
    expect(otherSides(entry(), accounts, [refund])).toEqual([]);
    expect(otherSides(entry(), accounts, [{ ...refund, recordState: "voided" }])).toHaveLength(1);
  });

  test("goes out when it was spent and comes in when it was received", () => {
    expect(draftAsTransfer(entry(), card, "t1", [], accounts)).toMatchObject({ kind: "transfer", date: "2026-12-05", account: "臺灣銀行", transferAccount: "台新信用卡", amount: "8800", category: "", note: "十二月" });
    expect(draftAsTransfer(entry({ kind: "income" }), card, "t1", [], accounts)).toMatchObject({ account: "台新信用卡", transferAccount: "臺灣銀行" });
  });
});

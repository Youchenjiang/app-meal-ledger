import { describe, expect, test } from "vitest";
import type { TransactionDraft } from "../appShell/drafts";
import { isAccountUnused, renameAccountInDrafts, renameAccountInRecords } from "./accountEdits";
import type { LocalLedgerRecord } from "./records";

const record = (id: string, overrides: Partial<LocalLedgerRecord>) => ({
  id, kind: "expense", recordState: "active", version: 1, status: "synced", accountId: "cash", accountName: "現金",
  transferAccountId: "", transferAccountName: "", feeAccountId: "", feeAccountName: "", ...overrides,
}) as LocalLedgerRecord;

describe("account edits", () => {
  test("a new name reaches both ends and the fee of a transfer, and nothing else", () => {
    const records = [
      record("spent", {}),
      record("moved", { kind: "transfer", accountId: "bank", accountName: "銀行", transferAccountId: "cash", transferAccountName: "現金", feeAccountId: "cash", feeAccountName: "現金" }),
      record("other", { accountId: "bank", accountName: "銀行" }),
    ];
    const renamed = renameAccountInRecords(records, "cash", "皮夾", "2026-12-26T00:00:00Z");
    expect(renamed.records.map((item) => [item.accountName, item.transferAccountName, item.feeAccountName, item.version, item.status])).toEqual([
      ["皮夾", "", "", 2, "local-only"], ["銀行", "皮夾", "皮夾", 2, "local-only"], ["銀行", "", "", 1, "synced"],
    ]);
    expect(renamed.auditEvents.map((event) => event.changedFields)).toEqual([["accountName"], ["transferAccountName", "feeAccountName"]]);
  });

  test("an account is unused only without entries, voided ones included, and without drafts", () => {
    const cash = { id: "cash", name: "現金", currency: "TWD" };
    const draft = { account: "銀行", transferAccount: "現金", feeAccount: "" } as TransactionDraft;
    expect(isAccountUnused(cash, [record("other", { accountId: "bank" })], [])).toBe(true);
    expect(isAccountUnused(cash, [record("gone", { recordState: "voided" })], [])).toBe(false);
    expect(isAccountUnused(cash, [], [draft])).toBe(false);
    expect(renameAccountInDrafts([draft], "現金", "皮夾")).toMatchObject([{ account: "銀行", transferAccount: "皮夾" }]);
  });
});

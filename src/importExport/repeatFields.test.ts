import { expect, test } from "vitest";
import { toCleanExportRow } from "../manualLedger/export";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { mapImportRow } from "./mapping";
import { repeatFromRow } from "./repeatFields";

const today = "2026-12-26";
const plain = {
  id: "new", kind: "expense", recordState: "active", localDate: "2026-12-05", accountId: "bank", accountName: "銀行", amount: "12000", currency: "TWD",
  category: "居住", counterparty: "房東", itemName: "房租", counterpartyMissing: false, itemNameMissing: false,
  recurrenceChoice: "current-cycle-only", recurrenceAmountMode: "fixed", recurrenceStatus: "inactive", refundLinkedRecordId: "",
} as LocalLedgerRecord;
const rent: LocalLedgerRecord = { ...plain, id: "rent", recurrenceChoice: "auto-record-next-cycle", recurrenceStatus: "active", repeatDay: 5, repeatNext: "2027-01-05" };

function exported(record: LocalLedgerRecord) {
  const row = toCleanExportRow(record);
  return mapImportRow(Object.keys(row), Object.values(row).map(String));
}

test("a running repeat goes on where the export left it", () => {
  expect(repeatFromRow(exported(rent), plain, [], today)).toEqual({
    recurrenceChoice: "auto-record-next-cycle", recurrenceAmountMode: "fixed", recurrenceStatus: "active", repeatDay: 5, repeatNext: "2027-01-05",
  });
  expect(repeatFromRow(exported({ ...rent, recurrenceStatus: "paused" }), plain, [], today)).toMatchObject({ recurrenceStatus: "paused" });
});

test("an old file does not fill in the months since, so the app asks first", () => {
  const repeat = repeatFromRow(exported({ ...rent, repeatNext: "2026-03-05" }), plain, [], today);
  expect(repeat).toMatchObject({ recurrenceStatus: "active" });
  expect(repeat).not.toHaveProperty("repeatNext");
});

test("a stopped repeat, a file that does not say, and one the ledger already has bring nothing", () => {
  expect(repeatFromRow(exported({ ...rent, recurrenceStatus: "inactive" }), plain, [], today)).toEqual({});
  expect(repeatFromRow({ recurrence_choice: "auto-record-next-cycle", recurrence_amount_mode: "fixed" }, plain, [], today)).toEqual({});
  expect(repeatFromRow(exported(rent), plain, [rent], today)).toEqual({});
  expect(repeatFromRow(exported(rent), { ...plain, kind: "adjustment" }, [], today)).toEqual({});
});

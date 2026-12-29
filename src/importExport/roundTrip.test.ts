import { describe, expect, test } from "vitest";
import { mapImportHeaders, mapImportRow } from "./mapping";
import { validateCsvText } from "./csv";
import { validateImportRows } from "./rowValidation";
import { serializeCleanCsv, toCleanExportRow } from "../manualLedger/export";
import type { LocalLedgerRecord } from "../manualLedger/records";

const accounts = [
  { name: "Cash", currency: "TWD" },
  { name: "Japan cash", currency: "JPY" },
];

function record(overrides: Partial<LocalLedgerRecord> = {}): LocalLedgerRecord {
  return {
    id: "record-1",
    idempotencyKey: "action-1",
    userId: "local-user",
    kind: "expense",
    status: "local-only",
    recordState: "active",
    version: 1,
    localDate: "2026-07-13",
    accountId: "cash",
    accountName: "Cash",
    amount: "417",
    currency: "TWD",
    category: "Daily",
    counterparty: "Store",
    counterpartyMissing: false,
    itemName: "Tea",
    itemNameMissing: false,
    transferAccountId: "",
    transferAccountName: "",
    transferMode: "same-currency",
    destinationAmount: "",
    destinationCurrency: "",
    feeAccountId: "",
    feeAccountName: "",
    feeAmount: "",
    feeCurrency: "",
    feeCategory: "",
    refundReason: "",
    refundSubtype: "refund",
    refundLinkedRecordId: "",
    refundExcessHandling: "unclassified",
    recurrenceChoice: "current-cycle-only",
    recurrenceAmountMode: "fixed",
    recurrenceStatus: "inactive",
    reason: "",
    timePrecision: "day",
    periodStart: "",
    periodEnd: "",
    note: "Bought after work",
    createdAt: "2026-07-13T00:00:00.000Z",
    updatedAt: "2026-07-13T00:00:00.000Z",
    ...overrides,
  };
}

function importExportRows(records: LocalLedgerRecord[]) {
  const validation = validateCsvText(serializeCleanCsv(records));
  expect(validation.ok).toBe(true);

  const mapping = mapImportHeaders(validation.headers);
  return validation.rows.map((row) => mapImportRow(validation.headers, row, mapping));
}

describe("clean export and import round-trip", () => {
  test("maps exported expense fields back into a valid import row", () => {
    const [row] = importExportRows([record({ counterparty: "全聯", itemName: "香蕉" })]);
    const [result] = validateImportRows([row], accounts);

    expect(result).toMatchObject({ ok: true });
    expect(result.normalized).toMatchObject({
      date: "2026-07-13",
      kind: "expense",
      account: "Cash",
      amount: "417",
      merchant: "全聯",
      item_name: "香蕉",
      notes: "Bought after work",
    });
  });

  test("preserves transfer legs and refund links through a clean CSV round-trip", () => {
    const rows = importExportRows([
      record({
        id: "transfer-1",
        kind: "transfer",
        amount: "10000",
        currency: "TWD",
        category: "",
        counterparty: "",
        itemName: "",
        transferAccountName: "Japan cash",
        transferMode: "cross-currency",
        destinationAmount: "46000",
        destinationCurrency: "JPY",
      }),
      record({
        id: "refund-1",
        kind: "refund",
        amount: "50",
        counterparty: "Store",
        itemName: "",
        category: "Daily",
        refundReason: "Return",
        refundLinkedRecordId: "expense-1",
        refundLinkedRecordIds: ["expense-1", "expense-2"],
      }),
    ]);
    const results = validateImportRows(rows, accounts);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ ok: true, normalized: { target_account: "Japan cash", target_amount: "46000", target_currency: "JPY" } });
    expect(results[1]).toMatchObject({ ok: true, normalized: { merchant: "Store", refund_linked_record_ids: "expense-1|expense-2" } });
  });

  test("preserves income, fund-addition, and grouping metadata through a clean CSV round-trip", () => {
    const rows = importExportRows([
      record({
        id: "income-1",
        kind: "income",
        category: "Salary",
        counterparty: "Part-time job",
        tags: ["monthly", "work"],
        event: "2026 summer",
        sourceLabel: "bank statement",
      }),
      record({
        id: "fund-1",
        kind: "fund-addition",
        category: "",
        counterparty: "Initial savings",
      }),
    ]);
    const results = validateImportRows(rows, accounts);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      ok: true,
      normalized: {
        source: "Part-time job",
        tags: "monthly|work",
        event: "2026 summer",
        source_label: "bank statement",
      },
    });
    expect(results[1]).toMatchObject({ ok: true, normalized: { source: "Initial savings" } });
  });

  test("does not put media bytes or base64 fields into the round-trip payload", () => {
    const csv = serializeCleanCsv([record()]);

    expect(csv).not.toContain("base64");
    expect(csv).not.toContain("image_bytes");
    expect(csv).not.toContain("data:image");
    expect(JSON.stringify(toCleanExportRow(record()))).not.toContain("media");
  });
});

test("a transfer exports the fee as it is now, so an import does not charge it twice", () => {
  const transfer = record({ id: "t", kind: "transfer", amount: "1000", transferAccountName: "Bank", feeAccountName: "Cash", feeAmount: "15", feeCurrency: "TWD", feeCategory: "Fee" });
  const fee = record({ id: "t-fee", amount: "15", category: "Fee", linkedRecordId: "t" });
  const feeOf = (records: LocalLedgerRecord[]) => {
    const { headers, rows } = validateCsvText(serializeCleanCsv(records));
    return ["fee_account", "fee_amount", "fee_currency", "fee_category"].map((name) => rows[0][headers.indexOf(name)]);
  };
  expect(feeOf([transfer, fee])).toEqual(["Cash", "15", "TWD", "Fee"]);
  expect(feeOf([transfer, { ...fee, amount: "10", category: "Daily" }])).toEqual(["Cash", "10", "TWD", "Daily"]);
  // Deleted, or moved to another day, where it stands by itself.
  expect(feeOf([transfer, { ...fee, recordState: "voided" }])).toEqual(["", "", "", ""]);
  expect(feeOf([transfer, { ...fee, localDate: "2026-07-14" }])).toEqual(["", "", "", ""]);
});

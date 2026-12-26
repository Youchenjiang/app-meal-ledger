import { describe, expect, test } from "vitest";
import type { LocalAccount } from "../manualLedger/accounts";
import { serializeCleanCsv } from "../manualLedger/export";
import { createOfficialRecordBundle, type LocalLedgerRecord } from "../manualLedger/records";
import { validateCsvText } from "./csv";
import { toImportedTransactionDraft } from "./recordDraft";
import { readImportFile, reviewImport } from "./review";

const cash = { id: "cash", name: "現金", currency: "TWD" } as LocalAccount;
const bank = { id: "bank", name: "銀行", currency: "TWD" } as LocalAccount;

function review(csv: string, { accounts = [cash, bank], records = [] as LocalLedgerRecord[], choices = {}, id = "file" } = {}) {
  const file = readImportFile("ledger.csv", id, validateCsvText(csv), records);
  return { file, ...reviewImport(file, accounts, ["日用", "飲料", "手續費", "AI"], choices) };
}

function importedRecords(csv: string, accounts: LocalAccount[], options: { records?: LocalLedgerRecord[]; id?: string } = {}): LocalLedgerRecord[] {
  return review(csv, { accounts, ...options }).items.filter((item) => item.group === "ready").flatMap((item) => {
    const draft = toImportedTransactionDraft(item.normalized, item.importId);
    const bundle = draft && createOfficialRecordBundle(draft, accounts, {
      userId: "local-user",
      recordId: `record-${item.importId}`,
      idempotencyKey: `import:${item.importId}`,
      createdAt: "2026-07-01T00:00:00.000Z",
    });
    return (bundle?.records ?? []).map((record, index) => index === 0 && item.sourceId ? { ...record, importedFromId: item.sourceId } : record);
  });
}

describe("import review", () => {
  test("reads the kind from what a row holds, and asks when it could be two", () => {
    const { items } = review([
      "日期,帳戶,金額,店家,名稱,種類,來源,後帳戶",
      "2026/7/1,現金,80,全聯,香蕉,日用,,",
      "2026/7/1,銀行,500,,,,,現金",
      "2026/7/1,銀行,30000,,,薪資,公司,",
    ].join("\n"));

    expect(items.map((item) => [item.normalized.kind, item.group])).toEqual([["expense", "ready"], ["transfer", "ready"], ["", "problem"]]);
  });

  test("names every account the file needs, with the currency it is used in", () => {
    const { missingAccounts, items } = review([
      "date,account,amount,currency,merchant,category,target_account",
      "2026-07-01,日幣現金,800,JPY,便利商店,飲料,",
      "2026-07-02,日幣現金,900,JPY,便利商店,飲料,",
      "2026-07-03,現金,900,,,,悠遊卡",
    ].join("\n"));

    expect(missingAccounts).toEqual([{ name: "日幣現金", currency: "JPY", count: 2 }, { name: "悠遊卡", currency: "TWD", count: 1 }]);
    expect(items.every((item) => item.group === "problem")).toBe(true);
  });

  test("asks about an unclear label unless it is one of the user's own categories", () => {
    const csv = "date,account,amount,merchant,category\n2026-07-01,現金,80,甲,特殊\n2026-07-01,現金,90,乙,AI\n";

    const asked = review(csv);
    expect(asked.unclearCategories).toMatchObject([{ label: "特殊", count: 1 }]);
    expect(asked.items.map((item) => item.group)).toEqual(["problem", "ready"]);

    const settled = review(csv, { choices: { categories: { 特殊: "日用" } } });
    expect(settled.unclearCategories).toEqual([]);
    expect(settled.items[0]).toMatchObject({ group: "ready", normalized: { category: "日用" } });
  });

  test("settles the kind once for a sheet that only keeps dates, categories, and amounts", () => {
    const csv = "日期,帳戶,種類,金額\n2026/7/1,現金,日用,80\n2026/7/2,現金,飲料,60\n";

    const asked = review(csv);
    expect(asked.unknownKinds).toBe(2);
    expect(asked.items.map((item) => item.group)).toEqual(["problem", "problem"]);

    const settled = review(csv, { choices: { kind: "expense" } });
    expect(settled.unknownKinds).toBe(0);
    expect(settled.items.map((item) => item.group)).toEqual(["ready", "ready"]);
    expect(toImportedTransactionDraft(settled.items[0].normalized, "x")).toMatchObject({ counterpartyMissing: true, itemNameMissing: true });
  });

  test("mentions unread columns, but not the ones only our own export writes", () => {
    const { file } = review("date,account,amount,心情,record_state,version\n2026-07-01,現金,80,好,active,1\n");
    expect(file.unusedHeaders).toEqual(["心情"]);
  });

  test("brings an export back without charging a transfer fee twice", () => {
    const csv = [
      "date,kind,account,amount,currency,merchant,item_name,category,target_account,fee_account,fee_amount,fee_currency,fee_category",
      "2026-07-01,transfer,銀行,1000,TWD,,,,現金,銀行,15,TWD,手續費",
      "2026-07-01,expense,現金,60,TWD,,紅茶,飲料,,,,,",
    ].join("\n");
    const records = importedRecords(csv, [cash, bank]);
    expect(records.map((record) => record.amount)).toEqual(["1000", "15", "60"]);

    const back = review(serializeCleanCsv(records));
    expect(back.file.unusedHeaders).toEqual([]);
    expect(back.items.map((item) => item.group)).toEqual(["ready", "duplicate", "ready"]);
    expect(back.items[1].duplicates[0]).toMatchObject({ candidateType: "transfer-fee", candidateRowNumber: 2 });
    expect(toImportedTransactionDraft(back.items[2].normalized, "x")).toMatchObject({ itemName: "紅茶", counterpartyMissing: true });
  });
});

describe("refunds in an export", () => {
  const header = "id,date,kind,account,amount,currency,merchant,item_name,category,refund_reason,refund_subtype,refund_linked_record_ids";
  const expense = "record-5f0c1d2e-aaaa,2026-07-01,expense,現金,80,TWD,全聯,香蕉,日用,,,";
  const refund = "record-5f0c1d2e-bbbb,2026-07-02,refund,現金,80,TWD,小明,,日用,代墊,payback,record-5f0c1d2e-aaaa";
  const csv = [header, refund, expense].join("\n");
  const linkOf = (records: LocalLedgerRecord[]) => records.find((record) => record.kind === "refund")?.refundLinkedRecordIds;

  test("a refund points at the copy of its expense that the import writes", () => {
    const records = importedRecords(csv, [cash]);
    const copy = records.find((record) => record.kind === "expense");
    expect(records).toHaveLength(2);
    expect(linkOf(records)).toEqual([copy?.id]);
  });

  test("the same file again brings nothing in, though every id changed on the way", () => {
    const records = importedRecords(csv, [cash]);
    expect(review(csv, { records, id: "again" }).items.map((item) => item.group)).toEqual(["duplicate", "duplicate"]);
    expect(review(serializeCleanCsv(records), { records, id: "again" }).items.map((item) => item.group)).toEqual(["duplicate", "duplicate"]);
  });

  test("a refund points at the expense already in the ledger when its row is a duplicate", () => {
    const [existing] = importedRecords([header, expense].join("\n"), [cash]);
    const plain = { ...existing, id: "typed-by-hand", importedFromId: undefined };
    expect(linkOf(importedRecords(csv, [cash], { records: [plain], id: "later" }))).toEqual(["typed-by-hand"]);
  });

  test("a refund in a second file finds the expense the first file brought in", () => {
    const first = importedRecords([header, expense].join("\n"), [cash]);
    expect(linkOf(importedRecords([header, refund].join("\n"), [cash], { records: first, id: "second" }))).toEqual([first[0].id]);
  });

  test("a refund whose expense is nowhere says so, and a payback waits for it", () => {
    const shop = refund.replace("payback", "refund");
    const { items } = review([header, refund, shop].join("\n"));
    expect(items.map((item) => [item.group, item.lostRefundLink])).toEqual([["problem", true], ["ready", true]]);
    expect(toImportedTransactionDraft(items[1].normalized, "x")).toMatchObject({ refundLinkedRecordId: "", refundLinkedRecordIds: [] });
  });

  test("an entry changed after the export is recognised as an older copy", () => {
    const [record] = importedRecords([header, expense].join("\n"), [cash]);
    const records = [{ ...record, amount: "95" }];
    expect(review([header, expense].join("\n"), { records }).items[0]).toMatchObject({ group: "duplicate", duplicates: [{ candidateType: "edited-record", candidateId: record.id }] });
  });

  test("row numbers used as ids do not tie two sheets together", () => {
    const numbered = [header, expense.replace("record-5f0c1d2e-aaaa", "1")].join("\n");
    const records = importedRecords(numbered, [cash]);
    const other = numbered.replace("80", "45").replace("香蕉", "牙膏");
    expect(review(other, { records, id: "other" }).items[0].group).toBe("ready");
  });
});

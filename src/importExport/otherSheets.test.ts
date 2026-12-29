import { describe, expect, test } from "vitest";
import type { LocalAccount } from "../manualLedger/accounts";
import { validateCsvBytes, validateCsvText } from "./csv";
import { plainAmount } from "./otherSheets";
import { readImportFile, reviewImport, type ImportChoices } from "./review";

const accounts = [{ id: "cash", name: "現金", currency: "TWD" }, { id: "bank", name: "銀行", currency: "TWD" }] as LocalAccount[];
const categories = ["早餐", "午餐", "飲料", "日用", "交通", "其他", "薪資", "其他收入"];

function read(csv: string, choices: ImportChoices = {}) {
  const checked = validateCsvText(csv);
  expect(checked.errors).toEqual([]);
  const file = readImportFile("other.csv", "file", checked, []);
  const review = reviewImport(file, accounts, categories, choices);
  return {
    file,
    review,
    rows: review.items.map(({ group, normalized: row }) => [group, row.kind, row.date, row.account, row.target_account || "", row.amount, row.category || "", row.item_name || row.merchant || row.source || ""]),
  };
}

describe("a ledger from another app", () => {
  test("money out and money in side by side, under a title, with a comma at the end of every line", () => {
    const { file, rows } = read([
      "我的帳本,,,,,,",
      "交易日期,付款方式,類別,項目,支出,收入,",
      "2026/7/1 12:30,現金,午餐,便當,\"NT$1,100\",0,",
      "2026/7/2,銀行,薪資,七月薪水,,\"45,000\",",
    ].join("\n"));
    expect(rows).toEqual([
      ["ready", "expense", "2026-07-01", "現金", "", "1100", "午餐", "便當"],
      ["ready", "income", "2026-07-02", "銀行", "", "45000", "薪資", "七月薪水"],
    ]);
    expect(file.skippedRows).toBe(1);
    expect(file.unusedHeaders).toEqual([]);
  });

  test("an income that only names where it arrived, a transfer, and the narrower category", () => {
    const { rows } = read([
      "Id,幣別,金額,分類,子分類,日期,付款(轉出),收款(轉入),備註,商家(公司)",
      "1,TWD,60,飲食,早餐,20260701,現金,,,美而美",
      "2,TWD,45000,收入,薪資,20260705,,銀行,,",
      "3,TWD,3000,轉帳,,20260706,銀行,現金,,",
      "4,TWD,30,行,停車,20260707,現金,,,",
    ].join("\n"), { kind: "expense" });
    expect(rows).toEqual([
      ["ready", "expense", "2026-07-01", "現金", "", "60", "早餐", "美而美"],
      ["ready", "income", "2026-07-05", "銀行", "", "45000", "薪資", "薪資"],
      ["ready", "transfer", "2026-07-06", "銀行", "現金", "3000", "轉帳", ""],
      ["ready", "expense", "2026-07-07", "現金", "", "30", "行", ""],
    ]);
  });

  test("minus signs say which way the money went, and a row without an account is asked about once", () => {
    const csv = "時間\t日期\t金額\t說明\n08:10\t115/7/1\t-65\t拿鐵\n09:00\t2026年7月2日\t+500\t朋友還錢\n";
    const asked = read(csv);
    expect(asked.review.unknownAccounts).toBe(2);
    expect(asked.rows.every(([group]) => group === "problem")).toBe(true);
    expect(read(csv, { account: "現金" }).rows).toEqual([
      ["ready", "expense", "2026-07-01", "現金", "", "65", "飲料", "拿鐵"],
      ["ready", "income", "2026-07-02", "現金", "", "500", "其他收入", "朋友還錢"],
    ]);
  });

  test("reads the text file Excel calls Unicode", () => {
    const text = "\ufeff日期\t帳戶\t金額\t品項\n2026/7/1\t現金\t80\t香蕉\n";
    const bytes = new Uint8Array(new Uint16Array([...text].map((character) => character.charCodeAt(0))).buffer);
    expect(validateCsvBytes(bytes)).toMatchObject({ ok: true, headers: ["日期", "帳戶", "金額", "品項"], rowCount: 1 });
  });

  test("reads an amount the way people write it", () => {
    expect(["NT$1,200", "180 元", "－80", "(35)", "+12.50", "12.00", "五十"].map(plainAmount)).toEqual(["1200", "180", "-80", "-35", "12.50", "12", "五十"]);
  });

  test("a correction keeps its minus, and what arrived is read like any price", () => {
    const { review } = read([
      "日期,帳戶,類型,金額,原因,後帳戶,目的金額",
      "2026/7/1,現金,調整,-500,數錯,,",
      "2026/7/2,銀行,轉帳,1000,,現金,$1000.00",
    ].join("\n"));
    expect(review.items.map(({ group, normalized: row }) => [group, row.kind, row.amount, row.target_amount || ""])).toEqual([["ready", "adjustment", "-500", ""], ["ready", "transfer", "1000", "1000"]]);
  });
});

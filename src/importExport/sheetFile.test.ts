import { describe, expect, test } from "vitest";
import { readSheetFile } from "./sheetFile";

// Three sheets written by openpyxl: 七月 and 八月 have a title above the same
// columns, with real dates in 七月, and 統計 holds a total.
const WORKBOOK = [
  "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",
].join("");

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

describe("an Excel file", () => {
  test("reads days, prices, and the sheets with the same columns as one", async () => {
    const sheet = await readSheetFile(bytesOf(WORKBOOK));
    expect(sheet).toMatchObject({ ok: true, errors: [], sheets: ["七月", "八月"], skippedRows: 1, headers: ["日期", "付款方式", "類別", "項目", "金額", "備註"] });
    expect(sheet.rows).toEqual([
      ["2026-07-01", "現金", "午餐", "便當", "110", ""],
      ["2026-07-02", "現金", "飲料", "咖啡", "65", "大杯"],
      ["2026/8/3", "銀行", "日用", "衛生紙", "NT$1,200", ""],
    ]);
  });

  test("says so when it is an old one, has a password, or is damaged", async () => {
    expect((await readSheetFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0]))).errors).toEqual(["這是舊的 Excel 檔（.xls）或有設密碼。請用 Excel 另存成沒有密碼的 .xlsx 再試一次。"]);
    expect((await readSheetFile(bytesOf(WORKBOOK).slice(0, 900))).errors).toEqual(["這個 Excel 檔打不開。請另存成 .xlsx 或 CSV 再試一次。"]);
  });

  test("still reads a CSV, whatever it is called", async () => {
    expect(await readSheetFile(new TextEncoder().encode("日期,金額\n2026/7/1,80\n"))).toMatchObject({ ok: true, sheets: [], rowCount: 1 });
  });
});

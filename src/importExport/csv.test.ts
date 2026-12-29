import { describe, expect, test } from "vitest";
import { csvImportLimits, validateCsvBytes, validateCsvText } from "./csv";

describe("CSV import validation", () => {
  test("accepts UTF-8 with BOM, quoted values, and normalized headers", () => {
    const result = validateCsvText("\ufeffdate,account,amount,merchant\r\n2026/07/13,Cash,417,\"Store, North\"\r\n");

    expect(result).toMatchObject({ ok: true, headers: ["date", "account", "amount", "merchant"], rowCount: 1 });
    expect(result.rows[0]).toEqual(["2026/07/13", "Cash", "417", "Store, North"]);
  });

  test("accepts legacy Traditional Chinese headers", () => {
    const result = validateCsvText("日期,帳戶,金額,店家\n2026/07/13,小狗錢包,70,全聯\n");

    expect(result.ok).toBe(true);
    expect(result.headers).toEqual(["日期", "帳戶", "金額", "店家"]);
  });

  test("reads the Big5 files that Excel saves on a Traditional Chinese Windows", () => {
    // 日期,金額 / 2026/7/1,80
    const bytes = new Uint8Array([0xa4, 0xe9, 0xb4, 0xc1, 0x2c, 0xaa, 0xf7, 0xc3, 0x42, 0x0a, ...new TextEncoder().encode("2026/7/1,80\n")]);

    expect(validateCsvBytes(bytes)).toMatchObject({ ok: true, headers: ["日期", "金額"], rowCount: 1 });
  });

  test("rejects unreadable text, malformed rows, and unsupported headers", () => {
    expect(validateCsvBytes(new Uint8Array([0xff, 0xfe])).errors).toContain("文字讀不出來。請在試算表另存成「CSV UTF-8」再試一次。");
    expect(validateCsvText("unknown,other\nvalue\n").errors).toContain("找不到認得的欄位。第一列要有日期、帳戶、金額這類名稱。");
    expect(validateCsvText("date,amount\n2026-07-13,417,extra\n").errors).toContain("第 2 列有 3 格，但標題有 2 格。");
  });

  test("rejects files above the row limit before processing", () => {
    const csv = `date,amount\n${Array.from({ length: csvImportLimits.maxRows + 1 }, (_, index) => `2026-07-13,${index}`).join("\n")}`;
    const result = validateCsvText(csv);

    expect(result.ok).toBe(false);
    expect(result.errors).toContain(`超過 ${csvImportLimits.maxRows} 列，請分成幾個檔案。`);
    expect(result.rowCount).toBe(csvImportLimits.maxRows + 1);
  });
});

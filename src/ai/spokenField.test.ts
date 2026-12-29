import { describe, expect, test } from "vitest";
import { buildFieldCorrectionSystemPrompt, type ModeBField } from "./modeB";
import { readSpokenField } from "./spokenField";

const context = { accounts: [{ name: "現金" }, { name: "台新" }, { name: "台新信用卡" }], categories: ["早餐", "午餐", "交通"], today: "2026-12-26" };

describe("readSpokenField", () => {
  test.each<[ModeBField, string, string]>([
    ["amount", "兩百五十", "250"], ["amount", "一千二。", "1200"], ["amount", "八塊", "8"], ["amount", "350 元", "350"], ["amount", "1,280元", "1280"], ["amount", "大概三百五", "350"], ["amount", "不知道", ""],
    ["date", "昨天", "2026-12-25"], ["date", "上禮拜五", "2026-12-18"], ["date", "十二月二十", "2026-12-20"], ["date", "不記得", ""],
    ["kind", "花錢", "支出"], ["kind", "薪水", "收入"], ["kind", "轉帳", "轉帳"],
    ["account", "用現金", "現金"], ["account", "臺新", "台新"], ["account", "刷台新信用卡", "台新信用卡"], ["account", "郵局", ""],
    ["category", "午餐", "午餐"], ["category", "早餐跟午餐", ""],
    ["itemName", "牛肉麵", ""],
  ])("%s: %s", (field, said, expected) => {
    expect(readSpokenField(field, said, context as never)).toBe(expected);
  });

  test("tells the model the right yesterday, east of Greenwich too", () => {
    expect(buildFieldCorrectionSystemPrompt("date", context as never)).toContain("「昨天」→2026-12-25");
  });
});

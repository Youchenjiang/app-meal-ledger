import { render, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { guessCategory } from "../ai/localParse";
import { LanguageProvider } from "../i18n/react";
import { CategoryOptions } from "./CategoryOptions";
import type { LocalLedgerRecord } from "./records";
import { splitUsual, UsualCategories, usualCategories } from "./usualCategories";

const categories = ["日用", "電子", "交通", "早餐", "午餐", "晚餐", "飲料", "娛樂", "其他"];
const spent = (category: string, localDate: string, more: Partial<LocalLedgerRecord> = {}) => ({ category, localDate, recordState: "confirmed", ...more }) as LocalLedgerRecord;

describe("the categories used most", () => {
  test("come first, counted over the last 90 days", () => {
    const records = [
      spent("飲料", "2026-12-24"), spent("飲料", "2026-12-25"), spent("飲料", "2026-12-26"),
      spent("午餐", "2026-12-25"), spent("午餐", "2026-12-26"),
      spent("交通", "2026-12-26"),
      spent("電子", "2026-05-01"), spent("電子", "2026-05-02"),
      spent("娛樂", "2026-12-26", { recordState: "voided" }), spent("娛樂", "2026-12-26", { recordState: "voided" }),
    ];
    expect(usualCategories(records, "2026-12-26")).toEqual(["飲料", "午餐"]);
  });

  test("are shown apart from the rest, and nothing is listed twice", () => {
    render(<LanguageProvider><UsualCategories.Provider value={["飲料", "午餐"]}><select><CategoryOptions categories={categories} /></select></UsualCategories.Provider></LanguageProvider>);
    expect(within(screen.getByRole("group", { name: "常用的" })).getAllByRole("option").map((option) => option.textContent)).toEqual(["飲料", "午餐"]);
    expect(screen.getAllByRole("option")).toHaveLength(categories.length);
  });

  test("leave a short list as it is", () => {
    expect(splitUsual(["早餐", "午餐", "晚餐"], ["午餐", "晚餐"])).toBeNull();
  });
});

test("the words of a form point to a category, or to none", () => {
  const context = { categories, hour: 12, history: [{ itemName: "", counterparty: "樓下", category: "晚餐" }] };
  expect(guessCategory("拿鐵", "", context)).toBe("飲料");
  expect(guessCategory("", "樓下", context)).toBe("晚餐");
  expect(guessCategory("計程車", "", context)).toBe("交通");
  expect(guessCategory("某某", "", context)).toBe("");
});

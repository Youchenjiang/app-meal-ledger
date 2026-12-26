import { describe, expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { askedRecords, findMeantRecord, readCommand } from "./command";

// 2026-12-26 is a Saturday.
const today = "2026-12-26";
const read = (sentence: string) => readCommand(sentence, today, { accounts: [{ name: "現金" }, { name: "台新信用卡" }, { name: "郵局" }], categories: ["午餐", "晚餐", "交通", "飲料"] });

describe("a sentence about the ledger", () => {
  test("changes the amount of the last entry, or of a named one", () => {
    for (const sentence of ["剛剛那筆改成80", "剛剛那筆是80才對", "上一筆改成 80 元", "把剛剛那筆改成八十", "不對，是80", "那筆的金額改成80塊。"]) {
      expect(read(sentence)).toEqual({ kind: "fix", name: "", to: { amount: "80" } });
    }
    expect(read("咖啡改成80")).toEqual({ kind: "fix", name: "咖啡", to: { amount: "80" } });
    expect(read("把剛剛的午餐改成一百二")).toEqual({ kind: "fix", name: "午餐", to: { amount: "120" } });
  });

  test("changes the day, the category or the account", () => {
    expect(read("剛剛那筆是昨天的")).toEqual({ kind: "fix", name: "", to: { date: "2026-12-25" } });
    expect(read("上一筆改成12/20")).toEqual({ kind: "fix", name: "", to: { date: "2026-12-20" } });
    expect(read("剛剛那筆改成晚餐")).toEqual({ kind: "fix", name: "", to: { category: "晚餐" } });
    expect(read("計程車的類別改成交通")).toEqual({ kind: "fix", name: "計程車", to: { category: "交通" } });
    expect(read("剛剛那筆是用郵局付的")).toEqual({ kind: "fix", name: "", to: { account: "郵局" } });
    expect(read("剛剛那筆是刷卡")).toEqual({ kind: "fix", name: "", to: { account: "台新信用卡" } });
    expect(read("剛剛那筆是牛肉麵")).toEqual({ kind: "fix", name: "", to: { itemName: "牛肉麵" } });
    expect(read("那筆是多少")).toBeNull();
    expect(read("剛剛那筆是錯的")).toEqual({ kind: "remove", name: "" });
  });

  test("takes an entry out", () => {
    for (const sentence of ["刪掉剛剛那筆", "上一筆刪掉", "取消上一筆", "最後一筆不要了", "剛剛記錯了"]) {
      expect(read(sentence)).toEqual({ kind: "remove", name: "" });
    }
    expect(read("刪掉咖啡那筆")).toMatchObject({ kind: "remove" });
    expect(read("把咖啡刪掉")).toEqual({ kind: "remove", name: "咖啡" });
  });

  test("asks what was spent, and in which time", () => {
    expect(read("今天花了多少")).toEqual({ kind: "ask", income: false, period: "今天", from: today, to: today, topic: "" });
    expect(read("這個月花了多少錢？")).toMatchObject({ period: "這個月", from: "2026-12-01", to: "2026-12-31", topic: "" });
    expect(read("上禮拜花多少")).toMatchObject({ from: "2026-12-14", to: "2026-12-20" });
    expect(read("上個月咖啡花了多少")).toMatchObject({ from: "2026-11-01", topic: "咖啡" });
    expect(read("在全聯總共花了多少錢")).toMatchObject({ period: "這個月", topic: "全聯" });
    expect(read("今年收入多少")).toMatchObject({ income: true, from: "2026-01-01" });
    expect(read("這個月還剩多少")).toEqual({ kind: "budget" });
  });

  test("saves what is waiting", () => {
    for (const sentence of ["存入", "全部存入", "好", "好了", "沒問題", "OK"]) expect(read(sentence)).toEqual({ kind: "save" });
    for (const sentence of ["好吃的麵80", "存入郵局3000", "對面早餐店60"]) expect(read(sentence)).toBeNull();
  });

  test("leaves what is an entry alone", () => {
    for (const sentence of ["午餐牛肉麵180", "咖啡80", "昨天晚餐200今天早餐60", "取消訂房手續費500", "停車30咖啡80", "一百多", "這個多少錢", "午餐", "改衣服300", "改褲子250", "換成美金3000"]) {
      expect(read(sentence)).toBeNull();
    }
  });
});

const record = (itemName: string, amount: string, localDate: string, more: Partial<LocalLedgerRecord> = {}) => ({
  id: `${itemName}-${localDate}`, kind: "expense", recordState: "confirmed", itemName, amount, currency: "TWD", localDate, category: "其他", counterparty: "", createdAt: `${localDate}T08:00:00.000Z`, ...more,
}) as LocalLedgerRecord;

test("finds the entry that is meant by when it was written down", () => {
  const records = [
    record("咖啡", "95", "2026-12-26", { createdAt: "2026-12-26T01:00:00.000Z" }),
    record("晚餐", "300", "2026-12-20", { createdAt: "2026-12-26T09:00:00.000Z" }),
    record("茶", "30", "2026-12-26", { createdAt: "2026-12-26T10:00:00.000Z", recordState: "voided" }),
  ];
  expect(findMeantRecord(records, "")?.itemName).toBe("晚餐");
  expect(findMeantRecord(records, "咖啡")?.itemName).toBe("咖啡");
  expect(findMeantRecord(records, "機票")).toBeNull();
});

test("answers about a category, a word, or meals", () => {
  const records = [
    record("拿鐵", "95", "2026-12-26", { category: "飲料" }),
    record("牛肉麵", "180", "2026-12-02", { category: "午餐" }),
    record("香蕉", "50", "2026-12-03", { category: "日用", counterparty: "全聯" }),
    record("拿鐵", "95", "2026-11-26", { category: "飲料" }),
  ];
  const asked = (sentence: string) => {
    const command = read(sentence);
    return command?.kind === "ask" ? askedRecords(records, command, today).map(({ amount }) => amount) : null;
  };
  expect(asked("這個月花了多少")).toEqual(["95", "180", "50"]);
  expect(asked("這個月飲料花了多少")).toEqual(["95"]);
  expect(asked("這個月吃飯花多少")).toEqual(["180"]);
  expect(asked("全聯花了多少")).toEqual(["50"]);
  expect(asked("去年花了多少")).toEqual([]);
});

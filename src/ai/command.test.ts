import { describe, expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { askedRecords, findMeantRecord, lastRecordOf, readCommand } from "./command";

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
  expect(findMeantRecord(records, "", today)?.itemName).toBe("晚餐");
  expect(findMeantRecord(records, "咖啡", today)?.itemName).toBe("咖啡");
  expect(findMeantRecord(records, "機票", today)).toBeNull();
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

test("does not take the lunch of today for the one of yesterday", () => {
  const records = [record("午餐", "90", "2026-12-25"), record("午餐", "120", "2026-12-26")];
  expect(findMeantRecord(records, "昨天的午餐", today)?.amount).toBe("90");
  expect(findMeantRecord(records, "昨天那筆", today)?.amount).toBe("90");
  expect(findMeantRecord(records, "午餐", today)?.amount).toBe("120");
  expect(findMeantRecord(records, "前天的午餐", today)).toBeNull();
});

test("reads questions about an account, a last time, and a new budget", () => {
  const known = { accounts: [{ name: "現金" }, { name: "臺灣銀行" }, { name: "台新信用卡" }], categories: ["午餐", "晚餐"] };
  const ask = (sentence: string) => readCommand(sentence, today, known);
  for (const sentence of ["台銀還有多少錢", "台灣銀行餘額", "我的台銀現在剩多少"]) expect(ask(sentence)).toEqual({ kind: "balance", account: "臺灣銀行" });
  expect(ask("台新卡要繳多少")).toEqual({ kind: "balance", account: "台新信用卡" });
  expect(ask("還有多少錢")).toEqual({ kind: "budget" });
  expect(ask("上次加油什麼時候")).toEqual({ kind: "last", topic: "加油" });
  expect(ask("上次買衛生紙多少錢？")).toEqual({ kind: "last", topic: "衛生紙" });
  expect(ask("房租付了沒")).toEqual({ kind: "last", topic: "房租" });
  expect(ask("電費繳了嗎")).toEqual({ kind: "last", topic: "電費" });
  expect(ask("每月預算設成兩萬")).toEqual({ kind: "set-budget", amount: "20000" });
  expect(ask("剛剛那筆是晚餐不是午餐")).toEqual({ kind: "fix", name: "", to: { category: "晚餐" } });
  expect(ask("剛剛那筆是刷台新")).toEqual({ kind: "fix", name: "", to: { account: "台新信用卡" } });
  expect(ask("十一月花了多少")).toMatchObject({ kind: "ask", from: "2026-11-01", topic: "" });
  for (const entry of ["房租付了12000", "上次的午餐120", "電費繳了800"]) expect(ask(entry)).toBeNull();
});

test("finds the last time something was paid for", () => {
  const records = [record("加油", "1200", "2026-12-20"), record("加油", "900", "2026-11-02"), record("房租", "12000", "2027-01-05")];
  expect(lastRecordOf(records, "加油", today)?.amount).toBe("1200");
  expect(lastRecordOf(records, "房租", today)).toBeNull();
});

test("records nothing when no money moved", () => {
  for (const sentence of ["今天沒花錢", "今天都沒有花錢", "午餐沒花錢"]) expect(read(sentence)).toEqual({ kind: "nothing" });
  expect(read("小明欠我五百")).toEqual({ kind: "owed", name: "小明", toMe: true, amount: "500" });
  expect(read("欠小明300")).toEqual({ kind: "owed", name: "小明", toMe: false, amount: "300" });
  for (const entry of ["茶30他欠我15", "小明還我500", "欠費補繳300", "花錢買書300"]) expect(read(entry)).toBeNull();
});

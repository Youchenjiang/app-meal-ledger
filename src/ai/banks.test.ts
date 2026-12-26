import { describe, expect, test } from "vitest";
import { accountNamed, asMeant, withOwnAccountNames } from "./banks";
import { parseLedgerSentence } from "./localParse";

const accounts = [{ name: "現金" }, { name: "臺灣銀行" }, { name: "中華郵政" }, { name: "台新信用卡" }];
const context = { accounts, categories: ["午餐", "日用", "居家", "飲料", "薪資", "其他", "其他收入"], today: "2026-12-26" };
const first = (sentence: string) => parseLedgerSentence(sentence, context)[0];

describe("a bank said in another way than its account is called", () => {
  test("pays from the account", () => {
    for (const bank of ["台銀", "臺銀", "台灣銀行", "臺灣銀行"]) {
      expect(first(`用${bank}付電費500`)).toMatchObject({ kind: "expense", account: "臺灣銀行", itemName: "電費", amount: "500" });
    }
    expect(first("電費1500從郵局扣款")).toMatchObject({ account: "中華郵政", itemName: "電費" });
    expect(first("台新刷卡買衣服1200")).toMatchObject({ account: "台新信用卡", itemName: "衣服" });
  });

  test("moves money between accounts", () => {
    expect(first("從台銀轉5000到郵局")).toMatchObject({ kind: "transfer", account: "臺灣銀行", transferAccount: "中華郵政" });
    expect(first("郵局領兩千")).toMatchObject({ kind: "transfer", account: "中華郵政", transferAccount: "現金", amount: "2000" });
    expect(first("存5000到郵局")).toMatchObject({ kind: "transfer", transferAccount: "中華郵政" });
    expect(first("從台銀繳台新卡費8800")).toMatchObject({ kind: "transfer", account: "臺灣銀行", transferAccount: "台新信用卡" });
    expect(first("繳台新8800")).toMatchObject({ kind: "transfer", transferAccount: "台新信用卡" });
  });

  test("keeps pay as income, in the account it came to", () => {
    expect(first("薪水45000存進台銀")).toMatchObject({ kind: "income", account: "臺灣銀行", amount: "45000" });
    expect(first("薪水入帳45000郵局")).toMatchObject({ kind: "income", account: "中華郵政" });
  });

  test("leaves the post office a place where parcels are sent", () => {
    expect(first("郵局寄包裹80")).toMatchObject({ kind: "expense", account: "", itemName: "郵局寄包裹" });
    expect(withOwnAccountNames("到郵局寄信30", accounts)).toBe("到郵局寄信30");
  });

  test("chooses nothing when two accounts fit", () => {
    expect(accountNamed("台新", [{ name: "台新存款" }, { name: "台新薪轉" }])).toBeNull();
    expect(accountNamed("台新卡", [{ name: "台新存款" }, { name: "台新信用卡" }])?.name).toBe("台新信用卡");
    expect(accountNamed("台新", [{ name: "台新存款" }, { name: "台新信用卡" }])?.name).toBe("台新存款");
    expect(accountNamed("台灣銀行", accounts)?.name).toBe("臺灣銀行");
    expect(accountNamed("玉山飯店", [{ name: "玉山銀行" }])).toBeNull();
  });
});

test("reads names as speech recognition writes them", () => {
  expect(asMeant("全連350")).toBe("全聯350");
  expect(asMeant("全連鎖")).toBe("全連鎖");
  expect(first("五十蘭65")).toMatchObject({ counterparty: "50嵐", amount: "65" });
});

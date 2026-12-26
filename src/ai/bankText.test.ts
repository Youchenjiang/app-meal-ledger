import { describe, expect, it } from "vitest";
import { readBankText } from "./bankText";
import type { LocalParseContext } from "./localParse";

// Every text here is made up, in the shape banks write them.
const context: LocalParseContext = {
  accounts: [{ name: "錢包" }, { name: "玉山信用卡" }, { name: "國泰 5678" }, { name: "LINE Pay" }],
  categories: ["早餐", "午餐", "晚餐", "交通", "日用", "娛樂", "其他"],
  today: "2026-12-26",
  hour: 9,
  history: [{ itemName: "拿鐵", counterparty: "街角咖啡", category: "早餐" }],
};

function only(text: string) {
  const reading = readBankText(text, context);
  if (reading.kind !== "purchase") throw new Error(`${reading.kind}: ${text}`);
  expect(reading.inputs).toHaveLength(1);
  return reading.inputs[0];
}

describe("purchase notices", () => {
  it.each([
    ["您於12/26 13:05在全聯消費新臺幣350元", { date: "2026-12-26", amount: "350", counterparty: "全聯", category: "日用" }],
    ["【玉山銀行】您的信用卡(末4碼1234)於12/25 13:05消費NT$1,280元，特約商店：全聯福利中心-板橋店，如非本人消費請洽客服。", { date: "2026-12-25", amount: "1280", counterparty: "全聯福利中心", account: "玉山信用卡" }],
    ["國泰世華銀行提醒您：您末四碼5678的信用卡於115/12/24 08:10在街角咖啡消費NT$95元，可用餘額12,345元", { date: "2026-12-24", amount: "95", counterparty: "街角咖啡", category: "早餐", account: "國泰 5678" }],
    ["中國信託刷卡通知：您尾號9012的卡片於2026年12月20日20時15分有一筆消費，金額：500，商店名稱：UBER TRIP", { date: "2026-12-20", amount: "500", counterparty: "UBER TRIP", category: "交通" }],
    ["您已於全家使用LINE Pay付款 85 元", { amount: "85", counterparty: "全家", account: "LINE Pay" }],
    ["台新銀行通知：您的卡片末四碼3456於12/26 09:30刷卡消費新臺幣2,000元(PCHOME)，本筆可享分期優惠", { amount: "2000", counterparty: "PChome" }],
    ["玉山銀行消費通知：12/26 10:00 簽帳金融卡在好市多消費 3,210 元，帳戶餘額 45,678 元", { amount: "3210", counterparty: "好市多" }],
    ["您的帳戶末五碼12345於12/26 11:00在中油扣款900元", { amount: "900", counterparty: "中油", category: "交通" }],
    ["【玉山銀行】\n您的信用卡\n12/26 12:30\n於麥當勞消費 169 元", { amount: "169", counterparty: "麥當勞", account: "玉山信用卡" }],
  ])("reads %s", (text, expected) => {
    expect(only(text)).toMatchObject({ kind: "expense", itemName: "", ...expected });
  });

  it("keeps the entry when the text names no shop, and leaves the shop empty", () => {
    const input = only("您的信用卡末四碼1234於12/26 13:05消費NT$350元，如有疑問請洽客服");
    expect(input).toMatchObject({ amount: "350", counterparty: "" });
    expect(input.explicit).not.toContain("counterparty");
  });

  it("uses the shop name the ledger already has", () => {
    const used = { ...context, history: [{ itemName: "", counterparty: "全聯", category: "午餐" }] };
    expect(readBankText("您的信用卡末四碼1234於12/26 13:05在全聯福利中心板橋店消費350元", used))
      .toMatchObject({ kind: "purchase", inputs: [{ counterparty: "全聯", category: "午餐" }] });
    expect(only("您的信用卡末四碼1234於12/26 13:05在7-11消費35元")).toMatchObject({ counterparty: "7-11", amount: "35" });
  });

  it("leaves the account to be checked when two could be meant", () => {
    const two = { ...context, accounts: [{ name: "玉山信用卡" }, { name: "玉山 Pi 卡" }] };
    const reading = readBankText("【玉山銀行】您的信用卡末4碼1234於12/26 13:05在全聯消費350元", two);
    expect(reading).toMatchObject({ kind: "purchase", inputs: [{ account: "" }] });
  });

  it("does not put one bank's purchase on another bank's card", () => {
    expect(only("【台新銀行】您的信用卡末4碼1234於12/26 13:05在全聯消費350元").account).toBe("");
  });

  it("asks for the local price of a foreign purchase, and keeps the foreign one", () => {
    const text = "您的信用卡末四碼1234於12/26 13:05在OPENAI消費USD 20.00";
    expect(readBankText(text, context)).toMatchObject({ kind: "purchase", foreign: "USD 20", inputs: [{ amount: "", note: "USD 20", counterparty: "OPENAI" }] });
    expect(only(`${text}(約新臺幣650元)`)).toMatchObject({ amount: "650" });
  });

  it("reads several texts pasted together", () => {
    const reading = readBankText("您的信用卡末四碼1234於12/25 13:05在全聯消費350元\n您的信用卡末四碼1234於12/26 08:00在全家消費60元", context);
    expect(reading).toMatchObject({ kind: "purchase", inputs: [{ date: "2026-12-25", amount: "350" }, { date: "2026-12-26", amount: "60" }] });
  });
});

describe("texts that are not a purchase", () => {
  it.each([
    "您正在全聯線上消費350元，驗證碼123456，請勿告訴他人",
    "【玉山銀行】OTP 123456，用於12/26 13:05交易NT$350",
    "G-123456 是您的驗證碼",
    "Your verification code is 482913",
    "您的一次性密碼為 9921",
    "您的信用卡末四碼1234於12/26在全聯消費350元\n您的驗證碼是123456",
  ])("never turns a code into an entry: %s", (text) => {
    expect(readBankText(text, context)).toEqual({ kind: "code" });
  });

  it.each([
    "您的信用卡末四碼1234於12/26 13:05在全聯消費350元，交易失敗",
    "您的信用卡末四碼1234於12/26 13:05在全聯刷退350元",
    "您的帳戶末五碼12345於12/26存入5,000元",
    "您的帳戶末五碼12345於12/26轉帳5,000元至他行",
    "您的帳戶末五碼12345於12/26 ATM提款3,000元",
    "【玉山銀行】您的信用卡帳單應繳金額12,000元，繳款截止日1/5",
    "您的信用卡款12,000元已於12/26扣款成功",
    "親愛的客戶您好，即日起至12/31刷卡消費滿3,000元享回饋300元",
    "親愛的客戶您好，12/31前於全聯消費300元，享9折優惠",
    "您的包裹已送達全家板橋門市，取貨付款350元",
    "您的電信費599元尚未繳納，請於12/31前付款",
    "您好，您預約的12/26 13:00看診請準時報到",
  ])("leaves out %s", (text) => {
    expect(readBankText(text, context)).toEqual({ kind: "no-purchase" });
  });
});

describe("ordinary sentences", () => {
  it.each(["午餐牛肉麵 180，咖啡 80", "全聯刷卡350", "昨天在好市多用玉山信用卡買菜 1200", "請您吃飯 500", "每個月房租 12000", "手機帳單 599"])("are left to the sentence parser: %s", (text) => {
    expect(readBankText(text, context)).toEqual({ kind: "sentence" });
  });
});

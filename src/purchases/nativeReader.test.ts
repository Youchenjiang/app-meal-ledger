import { describe, expect, it } from "vitest";
import { readMessage } from "./nativeReader";

// Made up: no real message of the user's bank has been seen yet.
const TODAY = "2026-12-30";

describe("readMessage", () => {
  it.each([
    ["【中華郵政】您的VISA金融卡末四碼1234於12/30 12:05在全聯消費249元", { amount: "249", shop: "全聯", date: "2026-12-30" }],
    ["郵局通知:您的VISA金融卡(末4碼1234)於115年12月29日20時15分消費NT$1,280元,特店:誠品書店", { amount: "1280", date: "2026-12-29" }],
    ["【中華郵政】VISA金融卡消費通知 卡號末四碼1234 金額:NT$90", { amount: "90", shop: "", date: "" }],
  ])("reads %s", (text, expected) => {
    const reading = readMessage(text, TODAY);
    expect(reading.kind).toBe("purchase");
    expect(reading.kind === "purchase" && reading.purchases[0]).toMatchObject(expected);
  });

  it.each([
    "【中華郵政】您於蝦皮消費249元,驗證碼為483920,請勿告知他人",
    "您的交易密碼為 48392011，5分鐘內有效",
    "Your OTP is 483920",
    "郵局網路刷卡 249元 動態碼483920",
    "認證序號：４８３９２０ 請於網頁輸入密碼",
  ])("leaves a one-time code alone: %s", (text) => {
    // The whole answer, so nothing of the text can hide in another field.
    expect(readMessage(text, TODAY)).toEqual({ kind: "code" });
  });

  it.each([
    "【中華郵政】您的帳戶末四碼1234於12/30存入5,000元",
    "【中華郵政】您的VISA金融卡末四碼1234於12/30 12:05消費249元失敗",
    "【中華郵政】您的VISA金融卡末四碼1234消費249元已退款",
  ])("records nothing for %s", (text) => {
    expect(readMessage(text, TODAY)).toEqual({ kind: "other" });
  });

  it("says that it did not understand instead of guessing an amount", () => {
    expect(readMessage("VISA 249 扣款 OK 12/30", TODAY)).toEqual({ kind: "unknown" });
  });

  it("keeps a foreign price as written and leaves the amount open", () => {
    const reading = readMessage("【中華郵政】您的VISA金融卡末四碼1234於12/30 12:05消費USD 12.50", TODAY);
    expect(reading).toMatchObject({ kind: "purchase", purchases: [{ amount: "", foreign: "USD 12.5" }] });
  });
});

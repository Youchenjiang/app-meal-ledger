import { BANKS } from "../ai/bankText";
import type { StatementLine } from "./lines";
import { COLUMN_WORDS } from "./readStatement";

// Shows how a statement is laid out without saying what is in it, so a layout
// the app cannot read can be passed on. Every digit becomes 0, and every letter
// is covered unless it belongs to a word that banks print on every statement.

const PRINTED_WORDS = [
  ...COLUMN_WORDS.flatMap(([, words]) => words), ...BANKS,
  "電子對帳單", "對帳單", "帳單", "月份", "期間", "戶名", "姓名", "帳號", "幣別", "新台幣", "台幣", "美元", "日圓", "合計", "總計", "小計", "總額",
  "承前餘額", "上期", "本期", "期初", "期末", "金融卡", "信用卡", "簽帳", "消費", "刷卡", "提款", "轉帳", "轉出", "轉入", "跨行", "薪資", "利息", "手續費",
  "代繳", "扣繳", "扣款", "存入", "退貨", "退款", "現金", "活期", "定期", "綜合", "存款", "放款", "銀行", "郵政", "網路", "語音", "資料", "列印", "客服", "專線",
  "VISA", "ATM", "TWD", "NTD", "NT", "USD", "JPY", "EUR",
].sort((a, b) => b.length - a.length);
const KEPT = new RegExp(PRINTED_WORDS.map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)).join("|"), "giu");
// 年 and 月 can be part of a name, so they are kept only after a number.
const DATE_PART = /(?<=\d\s*)[年月日時分頁]/gu;

export function maskText(text: string): string {
  const kept = new Set<number>();
  for (const pattern of [KEPT, DATE_PART]) {
    for (const match of text.matchAll(pattern)) for (let index = 0; index < match[0].length; index += 1) kept.add(match.index + index);
  }
  let index = 0;
  let masked = "";
  for (const letter of text) {
    if (/\d/u.test(letter)) masked += "0";
    else if (kept.has(index) || !/[\p{L}\p{N}]/u.test(letter)) masked += letter;
    else masked += /[a-z]/iu.test(letter) ? "x" : "〇";
    index += letter.length;
  }
  return masked;
}

const MASKED_LINES = 60;

export function maskLayout(lines: readonly StatementLine[]): string {
  const shown = lines.slice(0, MASKED_LINES).map(({ page, top, cells }) =>
    `${page}/${Math.round(top)} ${cells.map((cell) => `[${Math.round(cell.left)}-${Math.round(cell.right)}] ${maskText(cell.text)}`).join(" ")}`);
  return shown.join("\n");
}

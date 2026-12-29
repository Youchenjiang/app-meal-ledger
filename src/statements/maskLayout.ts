import { BANKS } from "../ai/banks";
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
const DATE_PART = /[年月日時分頁](?<=\d\s*.)/gu;

/** Where the printed words stand, also when their letters are set apart, as in 餘 額. */
function printedLetters(text: string): Set<number> {
  const places: number[] = [];
  let dense = "";
  [...text.matchAll(/\S/gu)].forEach((match) => {
    for (let index = 0; index < match[0].length; index += 1) places.push(match.index + index);
    dense += match[0];
  });
  const kept = new Set<number>();
  for (const match of dense.matchAll(KEPT)) {
    const from = places[match.index];
    const to = places[match.index + match[0].length - 1];
    // Two words that only meet across a space are not one printed word.
    const inside = text.slice(from, to + 1);
    const alone = !/\S/u.test(`${text[from - 1] ?? ""}${text[to + 1] ?? ""}`) && /^\S(?:\s+\S)+$/u.test(inside);
    if (inside !== match[0] && !alone) continue;
    for (let index = match.index; index < match.index + match[0].length; index += 1) kept.add(places[index]);
  }
  for (const match of text.matchAll(DATE_PART)) kept.add(match.index);
  return kept;
}

export function maskText(text: string): string {
  const kept = printedLetters(text);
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

const FIRST_LINES = 12;
const MOST_LINES = 140;
const LIKE_ROWS = 3;
const HAS_DATE = [/\d{1,4}\s*[/.年-]\s*\d{1,2}/u, /(?<!\d)(?:1\d{2}|20\d{2})\d{4}(?!\d)/u];
const hasDate = (text: string) => HAS_DATE.some((date) => date.test(text));

/** What the cells of a line are, which is the same for every row of one table. */
function shapeOf({ cells }: StatementLine): string {
  return cells.map(({ text }) => {
    if (hasDate(text)) return "d";
    return /^[-+(*$\s]*[\d,.]+[)\s元-]*$/u.test(text) ? "n" : "w";
  }).join("");
}

function isTelling(line: StatementLine): boolean {
  const text = line.cells.map((cell) => cell.text).join(" ").replace(/\s/gu, "");
  const columns = COLUMN_WORDS.filter(([, words]) => words.some((word) => text.includes(word))).length;
  return columns >= 2 || line.cells.some((cell) => hasDate(cell.text));
}

/**
 * The start of the statement, and every heading and dated row on any page with
 * its neighbours. A cover page would otherwise fill the whole text. Rows that
 * look alike are counted instead of repeated.
 */
export function maskLayout(lines: readonly StatementLine[]): string {
  const wanted = new Set<number>();
  lines.forEach((line, index) => {
    if (index < FIRST_LINES) wanted.add(index);
    if (isTelling(line)) for (const near of [index - 1, index, index + 1]) if (lines[near]) wanted.add(near);
  });
  const shown = [`${lines[lines.length - 1]?.page ?? 0}p ${lines.length}l`];
  let alike = 0;
  let left = 0;
  const closeGap = () => {
    if (left > 0) shown.push(`… ${left}`);
    left = 0;
  };
  for (let index = 0; index < lines.length && shown.length < MOST_LINES; index += 1) {
    const { page, top, cells } = lines[index];
    const shape = shapeOf(lines[index]);
    // A row can take two lines, so the line before the last one counts as well.
    const repeats = [1, 2].some((back) => index >= back && shapeOf(lines[index - back]) === shape);
    alike = repeats ? alike + 1 : 0;
    if (!wanted.has(index) || (index >= FIRST_LINES && alike > LIKE_ROWS * 2)) {
      left += 1;
      continue;
    }
    closeGap();
    const covered = cells.map((cell) => `[${Math.round(cell.left)}-${Math.round(cell.right)}] ${maskText(cell.text)}`);
    shown.push(`${page}/${Math.round(top)} ${covered.join(" ")}`);
  }
  closeGap();
  return shown.join("\n");
}

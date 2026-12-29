import { partOf, type StatementCell, type StatementLine } from "./lines";

// Finds the entries in the text of a bank statement.
//
// Banks lay their statements out differently and change them without notice, so
// nothing here is written for one bank. A statement is a table: a heading that
// names its columns, and rows that start with a date. Numbers are taken by the
// column they stand under, and where the statement prints a balance after every
// row, the balance is used to check each amount and its direction.

export type EntryDirection = "out" | "in";
/** What a row is, as far as its words say. Only purchases are chosen beforehand. */
export type EntryPurpose = "purchase" | "withdrawal" | "transfer" | "income" | "refund";

export type StatementEntry = {
  id: number;
  date: string;
  /** Always positive, without separators. */
  amount: string;
  direction: EntryDirection;
  purpose: EntryPurpose;
  /** The shop or the other party. Empty when the row names none. */
  party: string;
  /** The bank's own word for the row, such as 手續費 or 金融卡消費. */
  summary: string;
  /** Everything else the row says. */
  detail: string;
};

export type StatementReading = {
  entries: StatementEntry[];
  /** Rows that start with a date and hold a number, but could not be read. */
  unread: number;
  /** Rows of an account in another currency, which are left out. */
  foreign: number;
  /**
   * "agrees": every balance, or a printed total, fits the amounts.
   * "differs": at least one does not. "unknown": the file prints neither.
   */
  check: "agrees" | "differs" | "unknown";
  /** What the statement says was left at its end, over all accounts it lists. Null when it does not say, or does not add up. */
  closing: { date: string; balance: number } | null;
  /** The first lines, where a statement names its bank and account. */
  heading: string;
};

type WordKind = "shop" | "note" | "summary" | "other";
type ColumnKind = "date" | "out" | "in" | "amount" | "balance" | "shop" | "note" | "summary" | "other";
type Column = { kind: ColumnKind; left: number; right: number };

// The first word that fits wins, so longer names stand before the ones they contain.
export const COLUMN_WORDS: ReadonlyArray<[ColumnKind, readonly string[]]> = [
  ["other", ["支票號碼", "外幣金額", "原幣金額", "消費地金額", "外幣消費金額", "折算日", "匯率", "幣別", "手續費", "卡號末四碼", "卡號", "序號", "消費地", "國家", "地區", "分行", "櫃員", "經辦", "票號", "票據號碼", "對方帳號", "轉出入帳號", "帳號", "交易時間", "時間"]],
  ["balance", ["帳戶餘額", "結存金額", "存款餘額", "目前餘額", "可用餘額", "餘額", "結存", "結餘"]],
  ["out", ["支出金額", "提款金額", "提出金額", "轉出金額", "扣款金額", "支出", "提款", "提出", "支取", "借方", "付款金額"]],
  ["in", ["存入金額", "存款金額", "收入金額", "轉入金額", "存入", "收入", "存款", "貸方"]],
  ["amount", ["新台幣金額", "台幣金額", "臺幣金額", "消費金額", "交易金額", "入帳金額", "請款金額", "金額"]],
  ["date", ["年月日", "交易日期", "消費日期", "入帳日期", "記帳日期", "帳務日期", "入帳日", "消費日", "交易日", "起息日", "日期"]],
  ["shop", ["特約商店名稱", "特約商店", "商店名稱", "消費明細", "交易明細", "消費商店", "商店", "店名"]],
  ["note", ["備註", "附註", "註記", "交易說明", "消費說明", "說明", "交易資訊"]],
  ["summary", ["交易摘要", "摘要", "交易項目", "交易種類", "交易類別", "項目"]],
];
const MONEY_COLUMNS: ReadonlySet<ColumnKind> = new Set(["out", "in", "amount", "balance"]);

const DATE = String.raw`(?:\d{2,4}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{1,2}|\d{2,4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日|(?:1\d{2}|20\d{2})(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|\d{1,2}\/\d{1,2})`;
const MONTH = "0?[1-9]|1[0-2]";
const DAY = String.raw`0?[1-9]|[12]\d|3[01]`;
const TWO_DIGITS = String.raw`(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])`;
// Only under a heading for dates: without one, 1103 and 11-03 are just numbers.
const SHORT_DATE = new RegExp(String.raw`^((?:${MONTH})-(?:${DAY})|${TWO_DIGITS})(?![\d/.,-])\s*`, "u");
const SPACED_DATE = new RegExp(String.raw`^((?:1\d{2}|20\d{2}) (?:${MONTH}) (?:${DAY}))(?![\d/.,-])\s*`, "u");
const LEADING_DATE = new RegExp(String.raw`^(${DATE})(?![\d/.-])\s*`, "u");
// NT$1,280, -500, (200), $-35.50 and 60 CR.
const SIGN = String.raw`(?:([-+(])\s*)?`;
const MARK = String.raw`(?:(?:NT\$?|TWD|\$)\s*)?`;
const MONEY = new RegExp(String.raw`^\**\s*${MARK}${SIGN}${MARK}(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s*(\)|-|CR|DR|元)?$`, "iu");
const TOTAL_LINE = /合計|總計|小計|總額|累計|共計/u;
const SECTION_CURRENCY = /幣別:?(新台幣|台幣|NTD|TWD|美[元金]|日[圓元幣]|歐元|人民幣|港幣|[A-Z]{3})/iu;
const LOCAL_CURRENCY = /台幣|NTD|TWD/iu;
const NOT_A_ROW = /承前|承上|上期|前期|期初|期末|本期餘額|結轉/u;

const PAGE_WORDS = /卡號|末四碼|正卡|附卡|頁次|第\d+頁|次頁|續下頁/u;
/** A column can hold a word for the way the money went. */
const WAYS: Readonly<Record<string, EntryDirection>> = {
  借: "out", 支: "out", 支出: "out", 提: "out", 提出: "out", 扣: "out", 扣款: "out", 出: "out", 轉出: "out", 提款: "out", D: "out", DR: "out",
  貸: "in", 存: "in", 存入: "in", 收: "in", 收入: "in", 入: "in", 轉入: "in", 存款: "in", C: "in", CR: "in",
};

const FEE = /手續費|年費|違約金|工本費/u;
const REFUND = /退貨|退款|刷退|退刷|沖正|沖銷|回沖|退費/u;
const WITHDRAWAL = /提款|提現|領現|領款|現金提|ATM(?!.*轉)|CD提|無卡/iu;
const PURCHASE = /消費|刷卡|簽帳|VISA|購物|代繳|代扣|扣繳|自扣|電費|水費|瓦斯|電信|保費|學費/iu;
const INVESTED = /證券|交割|基金|申購|定期|定存|投資|貸款|房貸|信貸/u;
// Money another service collected, such as 電子支付扣款.
const COLLECTED = /扣款|支付|儲值|付款/u;
const TRANSFER = /轉帳|轉出|轉入|轉支|匯款|匯出|匯入|跨行轉|網轉|行動轉|卡費|卡款|信用卡|定存|定期|還款|繳款|證券|交割|轉存/u;

const compact = (text: string) => text.replace(/\s+/gu, "");

// --- Dates ------------------------------------------------------------------

type Period = { year: number; month: number };

function westernYear(year: number): number {
  return year < 1911 ? year + 1911 : year;
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function readDate(text: string, period: Period): string | null {
  const plain = SPACED_DATE.test(text) ? text.trim().replace(/ /gu, "/") : compact(text);
  if (/^\d{4}$/u.test(plain)) return readDate(`${plain.slice(0, 2)}/${plain.slice(2)}`, period);
  const dense = /^(\d{3,4})(\d{2})(\d{2})$/u.exec(plain);
  if (dense) return isoDate(westernYear(Number(dense[1])), Number(dense[2]), Number(dense[3]));
  const parts = plain.split(/[^\d]+/u).filter(Boolean).map(Number);
  if (parts.length === 3) return isoDate(westernYear(parts[0]), parts[1], parts[2]);
  if (parts.length !== 2) return null;
  // A row from December stands on a statement that closes in January.
  const [month, day] = parts;
  return isoDate(month > period.month ? period.year - 1 : period.year, month, day);
}

/** The month the statement closes, which gives its short dates their year. */
function periodOf(lines: readonly StatementLine[], today: string): Period {
  let last: Period | null = null;
  const text = lines.map((line) => compact(line.cells.map((cell) => cell.text).join(" "))).join("\n");
  for (const match of text.matchAll(/(?<!\d)(1\d{2}|20\d{2})(?:年|[/.-])(\d{1,2})(?!\d)/gu)) {
    const found = { year: westernYear(Number(match[1])), month: Number(match[2]) };
    if (found.month < 1 || found.month > 12) continue;
    if (!last || found.year * 12 + found.month > last.year * 12 + last.month) last = found;
  }
  return last ?? { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

// --- Columns ----------------------------------------------------------------

/** Every letter of a line with its place, because headings are often spaced out. */
function letters(cells: readonly StatementCell[]): Array<{ letter: string; left: number; right: number }> {
  return cells.flatMap((cell) => {
    return [...cell.text].map((_, index) => {
      const { text, left, right } = partOf(cell, index, index + 1);
      return { letter: text, left, right };
    });
  }).filter(({ letter }) => letter.trim());
}

function columnsIn(cells: readonly StatementCell[]): Column[] {
  const placed = letters(cells);
  let text = placed.map(({ letter }) => letter).join("");
  const columns: Column[] = [];
  for (const [kind, words] of COLUMN_WORDS) {
    for (const word of words) {
      for (let index = text.indexOf(word); index !== -1; index = text.indexOf(word)) {
        columns.push({ kind, left: placed[index].left, right: placed[index + word.length - 1].right });
        // Taken letters are blanked, so 餘額 is not found again inside 帳戶餘額.
        text = text.slice(0, index) + "\u0000".repeat(word.length) + text.slice(index + word.length);
      }
    }
  }
  return columns.sort((a, b) => a.left - b.left);
}

function isHeading(columns: readonly Column[]): boolean {
  return columns.some(({ kind }) => kind === "date") && columns.some(({ kind }) => MONEY_COLUMNS.has(kind)) && columns.length >= 3;
}

const HEADING_LINES = 3;

/** A heading can stand on one line, or have its words stacked over two or three. */
function headingAt(lines: readonly StatementLine[], index: number): { columns: Column[]; lines: number } | null {
  let cells: StatementCell[] = [];
  let best: { columns: Column[]; lines: number } | null = null;
  for (let count = 1; count <= HEADING_LINES; count += 1) {
    const line = lines[index + count - 1];
    const above = lines[index + count - 2];
    // Stacked words stand close together; a title above a table does not.
    if (!line || (count > 1 && (line.page !== above.page || line.top - above.top > Math.max(line.height, above.height) * 1.4))) break;
    if (/\d/u.test(line.cells.map((cell) => cell.text).join(""))) break;
    cells = count === 1 ? line.cells : stackedCells(cells, line.cells);
    const columns = columnsIn(cells);
    if (isHeading(columns) && (!best || columns.length > best.columns.length)) best = { columns, lines: count };
  }
  return best;
}

function stackedCells(upper: readonly StatementCell[], lower: readonly StatementCell[]): StatementCell[] {
  const rest = [...lower];
  const cells = upper.map((cell) => {
    const under = rest.findIndex((other) => other.left < cell.right && other.right > cell.left);
    if (under === -1) return cell;
    const [below] = rest.splice(under, 1);
    return { text: `${cell.text}${below.text}`, left: Math.min(cell.left, below.left), right: Math.max(cell.right, below.right) };
  });
  return [...cells, ...rest].sort((a, b) => a.left - b.left);
}

/** Words that stand under no heading belong to the next one: they start left of a centered heading, never right of their own. */
function wordColumnOf(cell: StatementCell, columns: readonly Column[]): Column | null {
  const near = columnOf(cell, columns, false);
  if (near && (cell.left < near.right || Math.abs(cell.left - near.left) < 6)) return near;
  return columns.find((column) => column.left >= cell.left) ?? columns[columns.length - 1] ?? null;
}

/** Numbers line up on the right, words on the left, and headings can be centered. */
function columnOf(cell: StatementCell, columns: readonly Column[], isNumber: boolean): Column | null {
  let best: { column: Column; distance: number } | null = null;
  for (const column of columns) {
    const overlaps = cell.left < column.right && cell.right > column.left;
    const edges = isNumber
      ? [Math.abs(cell.right - column.right), Math.abs((cell.left + cell.right) / 2 - (column.left + column.right) / 2)]
      : [Math.abs(cell.left - column.left), Math.abs((cell.left + cell.right) / 2 - (column.left + column.right) / 2)];
    const distance = Math.min(...edges) - (overlaps ? 20 : 0);
    if (!best || distance < best.distance) best = { column, distance };
  }
  return best && best.distance < 60 ? best.column : null;
}

// --- Rows -------------------------------------------------------------------

type Money = { value: number; negative: boolean; plus: boolean };

function readMoney(text: string): Money | null {
  const match = MONEY.exec(text.trim());
  // 0123 is the code of a branch or a teller, not a price.
  if (!match || /^0\d/u.test(match[2])) return null;
  const value = Number(match[2].replace(/,/gu, "") + (match[3] ?? ""));
  const negative = match[1] === "-" || match[1] === "(" || match[4] === "-" || match[4]?.toUpperCase() === "CR";
  return Number.isFinite(value) ? { value, negative, plus: match[1] === "+" } : null;
}

type Row = {
  date: string;
  amounts: Partial<Record<"out" | "in" | "amount" | "balance", Money>>;
  /** Numbers whose column is not known, from left to right. */
  loose: Money[];
  words: Partial<Record<WordKind, string>>;
  /** What a word such as 借 or 存入 says about the way the money went. */
  way: EntryDirection | null;
  /** The first row under a heading, whose balance may belong to another account. */
  first: boolean;
  foreign: boolean;
  /** The account a row starts with, where one table lists several. */
  account: string;
  page: number;
  top: number;
  height: number;
};

function addWords(row: Row, kind: WordKind, text: string) {
  row.words[kind] = row.words[kind] ? `${row.words[kind]} ${text}` : text;
}

function wordColumn(column: Column | null): WordKind {
  const kind = column?.kind;
  return kind === "shop" || kind === "note" || kind === "summary" ? kind : "other";
}

/**
 * Numbers that stand so close to their neighbours that they came as one cell.
 * They are taken off both ends, and only where they stand under a heading for
 * money, so the number in the name of a shop stays with it.
 */
function apart(cell: StatementCell, columns: readonly Column[]): StatementCell[] {
  if (!cell.text.includes(" ") || readMoney(cell.text)) return [cell];
  const isAmount = (part: StatementCell) => readMoney(part.text) !== null
    && (columns.length > 0 ? MONEY_COLUMNS.has(columnOf(part, columns, true)?.kind ?? "other") : /[,.]\d/u.test(part.text));
  const after: StatementCell[] = [];
  let rest = cell;
  for (let space = rest.text.lastIndexOf(" "); space !== -1; space = rest.text.lastIndexOf(" ")) {
    const last = partOf(rest, space + 1);
    if (!isAmount(last)) break;
    after.unshift(last);
    rest = partOf(rest, 0, space);
  }
  const before: StatementCell[] = [];
  for (let space = rest.text.indexOf(" "); space !== -1; space = rest.text.indexOf(" ")) {
    const first = partOf(rest, 0, space);
    if (!isAmount(first)) break;
    before.push(first);
    rest = partOf(rest, space + 1);
  }
  return [...before, rest, ...after];
}

const ACCOUNT_NUMBER = /^[\d*xX]{2}[\d*xX -]*[\d*xX]$/u;

/** Some tables name the account, or number the row, before its date. */
function afterAccount(cells: readonly StatementCell[], columns: readonly Column[]): { account: string; cells: readonly StatementCell[] } {
  const dates = columns.find(({ kind }) => kind === "date");
  if (!dates || cells.length === 0) return { account: "", cells };
  // The number can stand so close to the date that both came as one cell.
  const joined = /^([\d*xX-]{6,}) (?=\d{2,4}\s*[/.-]\s*\d)/u.exec(cells[0].text);
  if (joined) return { account: joined[1], cells: [partOf(cells[0], joined[0].length), ...cells.slice(1)] };
  const at = cells.findIndex((cell) => leadingDate(cell, columns));
  const before = cells.slice(0, Math.max(0, at));
  if (at < 1 || at > 2 || columnOf(cells[at], columns, false)?.kind !== "date" || before.some((cell) => cell.right > dates.right)) return { account: "", cells };
  return { account: before.find(({ text }) => text.length >= 6 && ACCOUNT_NUMBER.test(text))?.text ?? "", cells: cells.slice(at) };
}

/** A date in three cells, one each for the year, the month, and the day. */
function joinDate(cells: StatementCell[]): StatementCell[] {
  const [year, month, day, ...rest] = cells;
  if (!day) return cells;
  const text = `${year.text} ${month.text} ${day.text}`;
  return /^\d+ \d+ \d+$/u.test(text) && SPACED_DATE.test(text) ? [{ text, left: year.left, right: day.right }, ...rest] : cells;
}

function leadingDate(cell: StatementCell, columns: readonly Column[]): RegExpExecArray | null {
  const plain = LEADING_DATE.exec(cell.text);
  if (plain || !columns.some(({ kind }) => kind === "date")) return plain;
  return SPACED_DATE.exec(cell.text) ?? (columnOf(cell, columns, false)?.kind === "date" ? SHORT_DATE.exec(cell.text) : null);
}

type Dated = { dates: string[]; cells: StatementCell[] };

/** The dates a row starts with, and what is left of it. "unread" when only a later one is no real day. */
function datesOf(cells: readonly StatementCell[], columns: readonly Column[], period: Period): Dated | "unread" {
  const rest = joinDate(cells.map((cell) => ({ ...cell })));
  const dates: string[] = [];
  while (rest.length > 0) {
    const [cell] = rest;
    const match = leadingDate(cell, columns);
    // 1,234 in a first column is no date, and neither is a second number that
    // stands under a heading for money.
    if (!match || (dates.length > 0 && MONEY_COLUMNS.has(columnOf(cell, columns, true)?.kind ?? "other"))) break;
    const date = readDate(match[1], period);
    if (!date) return dates.length > 0 ? "unread" : { dates, cells: rest };
    dates.push(date);
    if (match[0].length < cell.text.length) rest[0] = partOf(cell, match[0].length);
    else rest.shift();
  }
  return { dates, cells: rest };
}

function placeCell(row: Row, cell: StatementCell, columns: readonly Column[]) {
  const money = readMoney(cell.text);
  const column = money ? columnOf(cell, columns, true) : wordColumnOf(cell, columns);
  const way = WAYS[cell.text.toUpperCase()] as EntryDirection | undefined;
  if (money && column && MONEY_COLUMNS.has(column.kind)) {
    row.amounts[column.kind as "out" | "in" | "amount" | "balance"] ??= money;
  } else if (money && !column) {
    row.loose.push(money);
  } else if (way && column?.kind !== "shop") {
    row.way ??= way;
    if (column?.kind === "summary") addWords(row, "summary", cell.text);
  } else if (/\p{L}/u.test(cell.text)) {
    addWords(row, wordColumn(column), cell.text);
  }
}

function readRow(line: StatementLine, columns: readonly Column[], period: Period): Row | "unread" | null {
  const own = afterAccount(line.cells, columns);
  const dated = datesOf(own.cells, columns, period);
  if (dated === "unread") return dated;
  const { dates: [date], cells } = dated;
  if (!date) return null;
  const row: Row = { date, amounts: {}, loose: [], words: {}, way: null, first: false, foreign: false, account: own.account, page: line.page, top: line.top, height: line.height };
  for (const cell of cells.flatMap((whole) => apart(whole, columns))) placeCell(row, cell, columns);
  if (Object.keys(row.amounts).length > 0 || row.loose.length > 0) return row;
  // An amount nobody could place is told, not passed over.
  return cells.some((cell) => /\d,\d{3}(?!\d)|\d\.\d{2}(?!\d)/u.test(cell.text)) ? "unread" : null;
}

/** The amount of a row, and the way the money went as far as its column says. */
function amountOf(row: Row): { money: Money | undefined; column: EntryDirection | null } {
  const { out, in: into, amount } = row.amounts;
  if (out?.value) return { money: out, column: "out" };
  if (into?.value) return { money: into, column: "in" };
  return { money: amount ?? row.loose[0], column: null };
}

function directionOf(row: Row, money: Money, column: EntryDirection | null, minusIsSpent: boolean): EntryDirection | null {
  if (!column && row.way) return row.way;
  if (!column && minusIsSpent) return money.negative ? "out" : "in";
  if (!money.negative) return column;
  return column === "in" ? "out" : "in";
}

function signOf(row: Row, previousBalance: number | null, minusIsSpent: boolean): { value: number; direction: EntryDirection | null; checked: boolean | null } | null {
  const { money, column } = amountOf(row);
  if (!money || money.value <= 0) return null;
  const direction = directionOf(row, money, column, minusIsSpent);
  const { value } = money;
  const after = balanceOf(row);
  if (after === null || previousBalance === null) return { value, direction, checked: null };
  const change = after - previousBalance;
  if (Math.abs(Math.abs(change) - value) >= 0.005) return { value, direction, checked: false };
  // The balance says which way the money went better than a column can.
  return { value, direction: change < 0 ? "out" : "in", checked: true };
}

function balanceOf(row: Row): number | null {
  const { balance } = row.amounts;
  if (balance) return balance.negative ? -balance.value : balance.value;
  return row.loose.length > 1 ? row.loose[row.loose.length - 1].value : null;
}

function purposeOf(text: string, direction: EntryDirection): EntryPurpose {
  if (direction === "in" && REFUND.test(text)) return "refund";
  if (direction === "in") return TRANSFER.test(text) ? "transfer" : "income";
  if (FEE.test(text)) return "purchase";
  if (WITHDRAWAL.test(text)) return "withdrawal";
  if (/卡費|卡款|信用卡(?!消費|刷卡)/u.test(text) || INVESTED.test(text)) return "transfer";
  if (PURCHASE.test(text) || COLLECTED.test(text)) return "purchase";
  return TRANSFER.test(text) ? "transfer" : "purchase";
}

function wordsOf(row: Row): Pick<StatementEntry, "party" | "summary" | "detail"> {
  const { shop, note, summary, other } = row.words;
  // A table without a heading has all of its words in one place.
  const party = shop ?? note ?? (summary ? "" : other ?? "");
  const detail = [shop ? note : "", party === other ? "" : other].filter(Boolean).join(" ");
  return { party: party.slice(0, 60), summary: (summary ?? "").slice(0, 40), detail: detail.slice(0, 120) };
}

/** Whether a line goes on with the words of the row above it: a long name takes two. */
function runsOn(row: Row, line: StatementLine, text: string): boolean {
  return !PAGE_WORDS.test(text) && line.page === row.page && line.top - row.top < row.height * 2.2;
}

function addRunOn(row: Row, line: StatementLine, columns: readonly Column[]) {
  for (const cell of line.cells) {
    const kind = wordColumn(wordColumnOf(cell, columns));
    if (kind !== "other" && /\p{L}/u.test(cell.text)) addWords(row, kind, cell.text);
  }
  row.top = line.top;
}

/** What 承前餘額 says was there before the first row. */
function broughtForward(row: Row): number | null {
  return balanceOf(row) ?? row.amounts.amount?.value ?? row.loose[0]?.value ?? null;
}

/** Whether the rows below are in a foreign currency, or null when the line does not say. */
function isForeign(text: string): boolean | null {
  const currency = SECTION_CURRENCY.exec(text)?.[1];
  return currency ? !LOCAL_CURRENCY.test(currency) : null;
}

/** A balance brought forward, or a total that is no row of its own. */
function isNoEntry(text: string, row: Row | null): boolean {
  return NOT_A_ROW.test(text) || (!row && TOTAL_LINE.test(text));
}

/** Reads the rows of a statement. Without a heading, the order of the numbers decides. */
export function readStatement(lines: readonly StatementLine[], today: string): StatementReading {
  const period = periodOf(lines, today);
  const heading = lines.slice(0, 20).map((line) => line.cells.map((cell) => cell.text).join(" ")).join("\n");
  const rows: Row[] = [];
  const totals: number[] = [];
  let columns: Column[] = [];
  let unread = 0;
  let opening: number | null = null;
  let current: Row | null = null;
  let underHeading = false;
  let inForeign = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const found = headingAt(lines, index);
    if (found) {
      ({ columns } = found);
      underHeading = true;
      index += found.lines - 1;
      current = null;
      continue;
    }
    const text = compact(line.cells.map((cell) => cell.text).join(" "));
    inForeign = isForeign(text) ?? inForeign;
    const row = readRow(line, columns, period);
    if (row === "unread") {
      unread += 1;
      current = null;
    } else if (isNoEntry(text, row)) {
      if (row && rows.length === 0) opening = broughtForward(row);
      totals.push(...numbersIn(text));
      current = null;
    } else if (row) {
      row.first = underHeading;
      row.foreign = inForeign;
      underHeading = false;
      rows.push(row);
      current = row;
    } else if (current && columns.length > 0 && runsOn(current, line, text)) {
      addRunOn(current, line, columns);
    } else {
      current = null;
    }
  }
  const kinds = new Set(columns.map(({ kind }) => kind));
  return finish(rows, { unread, opening, totals, heading, isCard: kinds.has("amount") && !kinds.has("out") && !kinds.has("in") });
}

function numbersIn(text: string): number[] {
  return [...text.matchAll(/-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/gu)].map(([number]) => Number(number.replace(/,/gu, "")));
}

/** Some statements print the newest row first, and their balances then run upwards. */
function runsUpwards(rows: readonly Row[]): boolean {
  const first = rows[0];
  const last = rows[rows.length - 1];
  return rows.length > 1 && first.date > last.date;
}

/**
 * On a card statement a minus is money back. An account that writes + and -,
 * or mostly -, means the way the money went.
 */
function saysMinusForSpent(rows: readonly Row[]): boolean {
  const signs = rows.flatMap((row) => row.amounts.amount ?? row.loose[0] ?? []);
  const minuses = signs.filter(({ negative }) => negative).length;
  return signs.some(({ plus }) => plus) || (minuses >= 3 && minuses * 2 > signs.length);
}

/** Whether a printed total is what the entries come to, with or without the money that came in. */
function fitsTotal(entries: readonly StatementEntry[], totals: readonly number[]): boolean {
  const sum = (direction: EntryDirection) => entries.reduce((total, entry) => total + (entry.direction === direction ? Number(entry.amount) : 0), 0);
  const spent = sum("out");
  const net = spent - sum("in");
  return entries.length > 0 && totals.some((total) => Math.abs(total - net) < 0.005 || Math.abs(total - spent) < 0.005);
}

function entryOf(row: Row, id: number, { value, direction: signed }: { value: number; direction: EntryDirection | null }, isCard: boolean, showsAccount: boolean): StatementEntry {
  const words = compact(Object.values(row.words).join(" "));
  // One column of amounts is a card statement: what it lists was spent.
  const direction = signed ?? (isCard && REFUND.test(words) ? "in" : "out");
  const cardPurpose = /繳/u.test(words) ? "transfer" : "refund";
  const said = wordsOf(row);
  return {
    id,
    date: row.date,
    amount: Number(value.toFixed(2)).toString(),
    direction,
    purpose: isCard && direction === "in" ? cardPurpose : purposeOf(words, direction),
    ...said,
    detail: [showsAccount && row.account ? row.account.slice(-5) : "", said.detail].filter(Boolean).join(" "),
  };
}

/** What is left at the end, when every account of the statement says it. */
function closingOf(entries: readonly StatementEntry[], balances: ReadonlyArray<number | null>): StatementReading["closing"] {
  if (balances.length === 0 || balances.includes(null)) return null;
  const date = entries.reduce((latest, entry) => entry.date > latest ? entry.date : latest, "");
  return { date, balance: Number(balances.reduce((sum: number, balance) => sum + (balance ?? 0), 0).toFixed(2)) };
}

/** Whether the numbers of the statement bear out what was read from it. */
function checkOf(entries: readonly StatementEntry[], totals: readonly number[], { fits, differs }: { fits: number; differs: number }): StatementReading["check"] {
  if (differs > 0) return "differs";
  return fits > 0 || fitsTotal(entries, totals) ? "agrees" : "unknown";
}

function finish(rows: Row[], { unread, opening, totals, heading, isCard: oneAmount }: { unread: number; opening: number | null; totals: number[]; heading: string; isCard: boolean }): StatementReading {
  const ordered = runsUpwards(rows) ? [...rows].reverse() : rows;
  const entries: StatementEntry[] = [];
  const minusIsSpent = saysMinusForSpent(rows);
  const isCard = oneAmount && !minusIsSpent && !rows.some(({ way }) => way);
  // Every account of a table has balances of its own.
  const balances = new Map<string, number | null>();
  const showsAccount = new Set(rows.map(({ account }) => account).filter(Boolean)).size > 1;
  let fits = 0;
  let differs = 0;
  let lost = unread;
  const local = ordered.filter((row) => !row.foreign);
  for (const row of local) {
    // What was brought forward is of the first account.
    const previous = balances.get(row.account) ?? (balances.size > 0 ? null : opening);
    const signed = signOf(row, previous, minusIsSpent);
    balances.set(row.account, balanceOf(row) ?? previous);
    if (!signed) {
      lost += 1;
      continue;
    }
    if (signed.checked) fits += 1;
    if (signed.checked === false && !row.first) differs += 1;
    entries.push(entryOf(row, entries.length, signed, isCard, showsAccount));
  }

  const check = checkOf(entries, totals, { fits, differs });
  const closing = check === "agrees" && lost === 0 ? closingOf(entries, [...balances.values()]) : null;
  return { entries, unread: lost, foreign: rows.length - local.length, check, closing, heading };
}

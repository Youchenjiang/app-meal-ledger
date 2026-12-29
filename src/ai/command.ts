import { shiftMonth } from "../appShell/dates";
import { ledgerDateKey } from "../manualLedger/ledgerGroups";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { searchRecords } from "../manualLedger/search";
import { accountNamed } from "./banks";
import { accountMentions, chineseNumber, findDate } from "./localParse";

/** One thing about an entry that a sentence changes. */
export type Fix = Readonly<{ amount: string } | { date: string } | { category: string } | { account: string } | { itemName: string }>;

type Known = Readonly<{ accounts: ReadonlyArray<{ name: string }>; categories: readonly string[] }>;

// Some sentences are about the ledger and not a new entry in it: 剛剛那筆改成
// 80, 刪掉上一筆, 這個月花了多少. They are read before anything else, on the
// device, and never become entries.

export type Command =
  // An empty name means the entry written last.
  | Readonly<{ kind: "fix"; name: string; to: Fix }>
  | Readonly<{ kind: "remove"; name: string }>
  | Readonly<{ kind: "budget" }>
  | Readonly<{ kind: "set-budget"; amount: string }>
  // 台銀還有多少錢, and when something was last paid for.
  | Readonly<{ kind: "balance"; account: string }>
  | Readonly<{ kind: "last"; topic: string }>
  // 存入 said out loud, for what is waiting on the page.
  | Readonly<{ kind: "save" }>
  // 今天沒花錢, and 小明欠我五百: no money moved.
  | Readonly<{ kind: "nothing" }>
  | Readonly<{ kind: "owed"; name: string; toMe: boolean; amount: string }>
  | Readonly<{ kind: "ask"; income: boolean; period: string; from: string; to: string; topic: string }>;

const LAST = "(?:剛剛|剛才|上|前|最後|最新)(?:面|的)?[那這一]{0,2}筆|[那這]一?筆";
const NUMBER = String.raw`(?:nt\$?|\$)?\s*(\d[\d,]*(?:\.\d+)?|[一二兩三四五六七八九十][零〇一二兩三四五六七八九十百千萬]*)\s*(?:元|塊錢|塊|圓)?`;
const TO = "(?:要|應該)?(?:改成|改為|更正成|更正為)";
const DROP = "(?:刪掉|刪除|取消|拿掉)";

const FIX_LAST = new RegExp(String.raw`^(?:把|將)?(?:${LAST})的?(?:金額|價錢)?(?:${TO}|改|應該是|是)\s*${NUMBER}(?:才對|才是)?$`, "iu");
const FIX_SAID = new RegExp(String.raw`^(?:不對|錯了|說錯了|打錯了)[,，\s]*(?:應該是|是|改成)\s*${NUMBER}$`, "iu");
const FIX_NAMED = new RegExp(String.raw`^(?:把|將)?(?:剛剛|剛才)?的?(.{1,12}?)(?:的?(?:金額|價錢))?${TO}\s*${NUMBER}$`, "iu");
const TAIL = "(?:的|買的|花的|付的|刷的|才對|才是)?";
const FIX_LAST_TO = new RegExp(`^(?:把|將)?(?:${LAST})的?(?:類別|分類|日期|帳戶)?(?:${TO}|改|應該是|是)(.{1,14}?)${TAIL}$`, "u");
const FIX_NAMED_TO = new RegExp(`^(?:把|將)?(?:剛剛|剛才)?的?(.{1,12}?)(?:的?(?:類別|分類|日期|帳戶))?${TO}(.{1,14}?)${TAIL}$`, "u");
// 剛剛那筆是牛肉麵 says what was bought.
const RENAME_LAST = new RegExp(String.raw`^(?:把|將)?(?:${LAST})(?:${TO}|應該是|是)([^\d,，錯對誰]{2,10}?)${TAIL}$`, "u");
const REMOVE_LAST = [
  new RegExp(`^(?:${DROP}|不要)(?:${LAST})$`, "u"),
  new RegExp(`^(?:把|將)?(?:${LAST})(?:${DROP}|不要|不算|記錯|是錯的)$`, "u"),
  /^(?:剛剛|剛才)?(?:記錯|取消)$/u,
];
const REMOVE_NAMED = [
  /^(?:刪掉|刪除)(?:剛剛|剛才)?的?(?:那筆)?(.{1,12})$/u,
  /^[把將](?:剛剛|剛才)?的?(?:那筆)?(.{1,12}?)(?:那筆)?(?:刪掉|刪除|拿掉)$/u,
];

const SAVE = /^(?:(?:全部|都|通通)?(?:存入|存起來|存檔|確認)|好|對|可以|沒問題|沒錯|ok)$/iu;

const NOTHING = /^(?:我?(?:今天|昨天|早餐|午餐|晚餐|中午|晚上|早上))*(?:都|完全)?沒有?花到?(?:什麼)?錢?$/u;
const THEY_OWE = new RegExp(String.raw`^([^\d,，]{1,6}?)(?:還|總共)?欠我錢?\s*${NUMBER}$`, "iu");
const I_OWE = new RegExp(String.raw`^我?(?:還|總共)?欠(?!款|費|繳|稅)([^\d,，]{1,6}?)錢?\s*${NUMBER}$`, "iu");

const HOW_MUCH = /多少[錢塊元]?$/u;
const MONEY_LEFT = [
  /^(?:這個?月|本月)?的?(?:預算)?我?[還只](?:剩下?|有|(?:能|可以)[花用])多少(?:錢|預算)?(?:可以[花用]|能花)?$/u,
  /^預算[還只]?剩下?多少錢?$/u,
];
const SET_BUDGET = new RegExp(String.raw`^(?:把|將)?我?(?:的|每個?月的?|這個?月的?|月)?預算(?:改成|改為|改|設定?成|設定?為|設定?|調成|是)?\s*${NUMBER}$`, "iu");
const HOLDER = "^(?:我的?)?(?:現在|目前)?(.{1,14}?)(?:裡面?)?(?:現在|目前)?";
const BALANCE = [
  new RegExp(`${HOLDER}[還只]?(?:剩下?|有|要繳|要付)多少錢?$`, "u"),
  new RegExp(`${HOLDER}的?餘額是?(?:多少)?$`, "u"),
];
const WHEN_OR_PRICE = "是?(?:什麼時候|何時|哪一?天|幾號|(?:花|付|繳)?了?多少錢?)";
const LAST_TIME = [
  new RegExp(`^我?(?:上一?次|上回|最近一次)(.{1,12}?)${WHEN_OR_PRICE}$`, "u"),
  new RegExp(`^(.{1,12}?)(?:上一?次|上回|最近一次)${WHEN_OR_PRICE}$`, "u"),
  /^我?(.{1,10}?)(?:已經)?[付繳][過了]?(?:了?沒有?|嗎)$/u,
];
const MONEY_IN = /賺|收入|進帳/u;
const ABOUT_SPENDING = /花|用掉|支出|吃了?|喝了?/u;

const pad = (value: number) => String(value).padStart(2, "0");

function daysBefore(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

type Period = { said: string; from: string; to: string };

function findPeriod(text: string, today: string): Period | null {
  const month = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  const sinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const wholeMonth = (value: string) => [`${value}-01`, `${value}-31`];
  const ranges: ReadonlyArray<[RegExp, (match: RegExpExecArray) => string[]]> = [
    [/今天|今日/u, () => [today, today]],
    [/昨天|昨日/u, () => [daysBefore(today, 1), daysBefore(today, 1)]],
    [/前天/u, () => [daysBefore(today, 2), daysBefore(today, 2)]],
    [/上個?(?:週|周|禮拜|星期)/u, () => [daysBefore(today, sinceMonday + 7), daysBefore(today, sinceMonday + 1)]],
    [/(?:這個?|本)(?:週|周|禮拜|星期)/u, () => [daysBefore(today, sinceMonday), today]],
    [/上個?月/u, () => wholeMonth(shiftMonth(month, -1))],
    [/這個?月|本月/u, () => wholeMonth(month)],
    [/今年/u, () => [`${year}-01-01`, `${year}-12-31`]],
    [/去年/u, () => [`${year - 1}-01-01`, `${year - 1}-12-31`]],
    // 11 月 is the last one that has begun.
    [/(1[0-2]|[1-9]|十[一二]?|[一二三四五六七八九])\s*月份?/u, (match) => {
      const said = Number(numberOf(match[1]));
      return wholeMonth(`${said > Number(month.slice(5)) ? year - 1 : year}-${pad(said)}`);
    }],
  ];
  for (const [pattern, range] of ranges) {
    const match = pattern.exec(text);
    if (!match) continue;
    const [from, to] = range(match);
    return { said: match[0], from, to };
  }
  return null;
}

function numberOf(said: string): string {
  const value = /\d/u.test(said) ? Number(said.replace(/,/gu, "")) : chineseNumber(said);
  return value && value > 0 ? String(value) : "";
}

/** 台新 is the card when the user has nothing else at that bank. */
function accountOrCard(said: string, accounts: Known["accounts"]): { name: string } | null {
  return accountNamed(said, accounts) ?? accountNamed(`${said}卡`, accounts);
}

/** 昨天, 晚餐 or 台新 as the day, the category or the account of an entry. */
function fixTo(value: string, today: string, { accounts, categories }: Known): Fix | null {
  const found = findDate(value, today);
  if (found?.matched === value) return { date: found.date };
  const category = categories.find((name) => name === value || `${name}類` === value);
  if (category) return { category };
  const payer = value.replace(/^[用刷從]/u, "").replace(/[付刷]$/u, "");
  const own = (/^刷|刷$/u.test(value) ? accountNamed(`${payer}卡`, accounts) : null) ?? accountOrCard(payer, accounts);
  if (own) return { account: own.name };
  const [mention] = accountMentions(value, accounts, false);
  if (mention && payer.length <= mention.length + 1) return { account: mention.name };
  const cards = accounts.filter(({ name }) => name.includes("信用卡"));
  return /^(?:刷卡|信用卡)$/u.test(value) && cards.length === 1 ? { account: cards[0].name } : null;
}

function question(said: string, today: string): Command | null {
  if (MONEY_LEFT.some((words) => words.test(said))) return { kind: "budget" };
  if (!HOW_MUCH.test(said)) return null;
  const period = findPeriod(said, today);
  const income = MONEY_IN.test(said);
  // 這個多少錢 asks for a price, which the ledger does not know.
  if (!period && !income && !ABOUT_SPENDING.test(said)) return null;
  const topic = said.replace(HOW_MUCH, "").replace(period?.said ?? "", "")
    .replace(/總共|一共|花掉|花費|花了?|用掉|支出|收入|進帳|賺了?|[我在的了共是買錢\s,，]/gu, "");
  const month = findPeriod("這個月", today) as Period;
  const { said: label, from, to } = period ?? month;
  return { kind: "ask", income, period: label, from, to, topic };
}

/** 台銀花了多少 asks about 臺灣銀行. */
function askedIn(said: string, today: string, accounts: Known["accounts"]): Command | null {
  const asked = question(said, today);
  return asked?.kind === "ask" ? { ...asked, topic: accountNamed(asked.topic, accounts)?.name ?? asked.topic } : asked;
}

function owedIn(whole: string): Command | null {
  const toMe = THEY_OWE.exec(whole);
  const owed = toMe ?? I_OWE.exec(whole);
  return owed && { kind: "owed", name: owed[1].trim(), toMe: toMe !== null, amount: numberOf(owed[2]) };
}

function budgetIn(said: string): Command | null {
  const amount = numberOf(SET_BUDGET.exec(said)?.[1] ?? "");
  return amount ? { kind: "set-budget", amount } : null;
}

function balanceIn(said: string, accounts: Known["accounts"]): Command | null {
  const holder = BALANCE.map((words) => words.exec(said)?.[1]).find(Boolean);
  const account = holder ? accountOrCard(holder, accounts) : null;
  return account && { kind: "balance", account: account.name };
}

function lastTimeIn(whole: string): Command | null {
  for (const pattern of LAST_TIME) {
    const topic = pattern.exec(whole)?.[1].replace(/^[買繳付去](?=.)|的$/gu, "").trim();
    if (topic) return { kind: "last", topic };
  }
  return null;
}

/** 剛剛那筆改成 80, 午餐改成昨天 and 剛剛那筆是牛肉麵. */
function fixIn(said: string, today: string, known: Known): Command | null {
  const last = FIX_LAST.exec(said) ?? FIX_SAID.exec(said);
  const named = last ? null : FIX_NAMED.exec(said);
  const amount = numberOf(last?.[1] ?? named?.[2] ?? "");
  if (amount) return { kind: "fix", name: named?.[1].trim() ?? "", to: { amount } };
  const lastTo = FIX_LAST_TO.exec(said);
  const namedTo = lastTo ? null : FIX_NAMED_TO.exec(said);
  const to = fixTo((lastTo?.[1] ?? namedTo?.[2] ?? "").trim(), today, known);
  if (to) return { kind: "fix", name: namedTo?.[1].trim() ?? "", to };
  const itemName = RENAME_LAST.exec(said)?.[1];
  return itemName && !/多少|什麼|哪/u.test(itemName) ? { kind: "fix", name: "", to: { itemName } } : null;
}

function removeIn(said: string): Command | null {
  if (REMOVE_LAST.some((pattern) => pattern.test(said))) return { kind: "remove", name: "" };
  for (const pattern of REMOVE_NAMED) {
    const match = pattern.exec(said);
    if (match) return { kind: "remove", name: match[1].trim() };
  }
  return null;
}

// Nobody orders in more words than this, so a long text is not searched for it.
const LONGEST_COMMAND = 200;

/** What a sentence asks the ledger to do, or null when it tells of money. */
export function readCommand(sentence: string, today: string, known: Known): Command | null {
  if (sentence.length > LONGEST_COMMAND) return null;
  const whole = sentence.normalize("NFKC").trim()
    .replace(/^(?:幫我|請|麻煩|欸|那個)+/u, "")
    .replace(/[\s。.!?~]+$/u, "")
    // 是晚餐不是午餐 says what it is first.
    .replace(/(?<=是[^,，是]{1,10})[,，\s]*而?不是[^,，]+$/u, "");
  const said = whole
    .replace(/(?<=.)(?:了|喔|啦|吧|呢|嗎|好了)+$/u, "");
  if (SAVE.test(said)) return { kind: "save" };
  if (NOTHING.test(whole)) return { kind: "nothing" };
  return owedIn(whole) ?? budgetIn(said) ?? balanceIn(said, known.accounts) ?? lastTimeIn(whole)
    ?? fixIn(said, today, known) ?? removeIn(said) ?? askedIn(said, today, known.accounts);
}

type Named = Readonly<{ itemName?: unknown; counterparty?: unknown; category?: unknown; date?: unknown; localDate?: unknown }>;

/** The position of the entry that is meant, the latest one first; -1 when there is none. */
export function findMeant(entries: readonly Named[], name: string, today: string): number {
  if (!name) return entries.length - 1;
  // 昨天的午餐 is not the lunch of today.
  const day = findDate(name, today);
  const onDay = (entry: Named) => !day || (entry.localDate ?? entry.date) === day.date;
  const wanted = (day ? `${name.slice(0, day.start)}${name.slice(day.end)}`.replace(/^的|的$|那筆$/gu, "") : name).trim().toLocaleLowerCase();
  const calls = (value: unknown) => typeof value === "string" && value !== "" && (value.toLocaleLowerCase().includes(wanted) || wanted.includes(value.toLocaleLowerCase()));
  for (const fields of [["itemName", "counterparty"], ["category"]] as const) {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      if (!onDay(entries[index])) continue;
      if (!wanted || fields.some((field) => calls(entries[index][field]))) return index;
    }
  }
  return -1;
}

const CHANGEABLE: ReadonlySet<LocalLedgerRecord["kind"]> = new Set(["expense", "income", "refund"]);

/** The record in the ledger that is meant, by when it was written down. */
export function findMeantRecord(records: readonly LocalLedgerRecord[], name: string, today: string): LocalLedgerRecord | null {
  const written = records
    .filter((record) => record.recordState !== "voided" && !record.linkedRecordId && CHANGEABLE.has(record.kind))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  return written[findMeant(written, name, today)] ?? null;
}

const MEALS = new Set(["早餐", "早午餐", "午餐", "晚餐", "宵夜", "點心", "飲食"]);

/** The entries a question is about. */
export function askedRecords(records: readonly LocalLedgerRecord[], ask: Extract<Command, { kind: "ask" }>, today: string): LocalLedgerRecord[] {
  const { topic, from, to, income } = ask;
  const within = records.filter((record) => {
    const day = ledgerDateKey(record);
    return record.recordState !== "voided" && day >= from && day <= to && (record.kind === "income") === income;
  });
  if (!topic) return within;
  if (/^(?:吃|吃飯|吃東西|飲食|餐費|伙食費?|三餐)$/u.test(topic)) return within.filter(({ category }) => MEALS.has(category));
  if (topic === "喝") return within.filter(({ category }) => category === "飲料");
  const inCategory = within.filter(({ category }) => category === topic);
  return inCategory.length > 0 ? inCategory : searchRecords(within, topic, today);
}

/** The latest entry about something, by its day. */
export function lastRecordOf(records: readonly LocalLedgerRecord[], topic: string, today: string): LocalLedgerRecord | null {
  const counted = records.filter((record) => record.recordState !== "voided" && record.kind !== "adjustment" && record.kind !== "fund-addition" && ledgerDateKey(record) <= today);
  const named = searchRecords(counted, topic, today);
  const found = named.length > 0 ? named : counted.filter(({ category }) => category === topic);
  return [...found].sort((left, right) => ledgerDateKey(left).localeCompare(ledgerDateKey(right)) || left.createdAt.localeCompare(right.createdAt)).pop() ?? null;
}

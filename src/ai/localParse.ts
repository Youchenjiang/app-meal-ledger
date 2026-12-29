import { asMeant, banksIn, isCreditCard, plainName, withOwnAccountNames } from "./banks";
import type { AiSuggestionInput } from "./parse";
import { repeatEveryFields, type RepeatEvery } from "../appShell/drafts";

// On-device parser for spoken or typed ledger sentences.
//
// The cloud model needs a signed-in session, a deployed function, and a working
// provider. When any of those is missing the primary capture flow used to end
// in an error message, so 「午餐牛肉麵 180 咖啡 80」 recorded nothing at all. This
// module turns the sentence into the same suggestion shape the model returns,
// with plain rules and no network, so the flow always ends in something the
// user can check and save. It never writes a record: its output goes through
// the same draft validation and confirmation as a model answer (ADR 0003).

export type LocalParseHistoryEntry = {
  itemName: string;
  counterparty: string;
  category: string;
};

export type LocalParseContext = {
  accounts: ReadonlyArray<{ name: string; currency?: string }>;
  categories: readonly string[];
  today: string;
  // Hour of day (0-23), used to tell breakfast from dinner when the sentence
  // names a food but no meal.
  hour?: number;
  // Newest first. A repeated item or shop reuses the category it had last time.
  history?: readonly LocalParseHistoryEntry[];
};

// --- Protected names --------------------------------------------------------
// Shop and product names that contain digits or number words. They are swapped
// for a single private-use character before amounts are read, so 五十嵐 is a
// tea shop and not 50.

const PROTECTED_NAMES = [
  "五十嵐", "50嵐", "八方雲集", "四海遊龍", "三商巧福", "一蘭", "一風堂", "一芳", "一沐日",
  "二十一世紀", "二一世紀", "21世紀", "21plus", "七里香", "三明治", "三杯雞", "三杯", "三寶飯", "百香果", "百貨",
  "千層", "萬巒", "八寶", "五香", "九層塔", "十全", "一中", "三角飯糰", "買一送一", "千元", "百元",
  "7-ELEVEN", "7-11", "7 11", "711", "85度C", "85度c", "85°C", "1+1", "101大樓", "台北101", "3C",
];

const PROTECTED_PATTERNS = [/iphone\s*\d{1,2}(?:\s*(?:pro|plus|max|air))*/giu, /\bps\s*[345]\b/giu, /switch\s*2/giu, /9[258](?=無鉛|汽油|加滿)/gu, /(?:\d{1,2}|[一二三四五六七八九十]{1,2})號(?=電池|餐(?![廳費])|套餐|出口|線)/gu];
const FIRST_PLACEHOLDER = 0xe000;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function protectNames(text: string, extraNames: readonly string[]): { text: string; restore: (value: string) => string } {
  const found: string[] = [];
  const swap = (match: string) => {
    found.push(match);
    return String.fromCodePoint(FIRST_PLACEHOLDER + found.length - 1);
  };
  const names = [...PROTECTED_NAMES, ...extraNames.filter((name) => /[\d一二兩三四五六七八九十百千萬]/u.test(name))]
    .sort((a, b) => b.length - a.length);
  let next = text;
  for (const name of names) {
    // A name that is only a number ("711") must not swallow part of a longer
    // number ("7110"), so it needs a non-digit on both sides.
    const guard = /^\d+$/.test(name) ? [String.raw`(?<!\d)`, String.raw`(?!\d)`] : ["", ""];
    next = next.replace(new RegExp(`${guard[0]}${escapeRegExp(name)}${guard[1]}`, "giu"), swap);
  }
  for (const pattern of PROTECTED_PATTERNS) next = next.replace(pattern, swap);
  return {
    text: next,
    restore: (value) => value.replace(/[\uE000-\uEFFF]/gu, (char) => found[char.charCodeAt(0) - FIRST_PLACEHOLDER] ?? ""),
  };
}

// --- Numbers ----------------------------------------------------------------

const CHINESE_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};
const CHINESE_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };

/**
 * Reads a spoken Chinese number. A trailing digit takes the next unit down, the
 * way people say prices: 兩百五 is 250, 一千二 is 1200, 三萬五 is 35000, while
 * 一百零五 stays 105.
 */
export function chineseNumber(value: string): number | null {
  if (!/^[零〇一二兩三四五六七八九十百千萬]+$/u.test(value)) return null;
  const [high, low, ...rest] = value.split("萬") as [string, string?, ...string[]];
  if (rest.length > 0) return null;
  if (low === undefined) return chineseBelowTenThousand(high);
  const upper = chineseBelowTenThousand(high);
  if (upper === null) return null;
  if (!low) return upper * 10_000;
  const shorthand = low.length === 1 ? CHINESE_DIGITS[low] : undefined;
  if (shorthand !== undefined) return upper * 10_000 + shorthand * 1000;
  const lower = chineseBelowTenThousand(low);
  return lower === null ? null : upper * 10_000 + lower;
}

function chineseBelowTenThousand(value: string): number | null {
  if (!value) return null;
  if (!/[十百千]/u.test(value)) return Number([...value].map((char) => CHINESE_DIGITS[char]).join(""));
  let total = 0;
  let digit: number | null = null;
  let lastUnit = 0;
  let sawZero = false;
  for (const char of value) {
    const unit = CHINESE_UNITS[char] as number | undefined;
    if (unit !== undefined) {
      if (digit === null && unit !== 10) return null;
      total += (digit ?? 1) * unit;
      digit = null;
      lastUnit = unit;
      sawZero = false;
    } else if (CHINESE_DIGITS[char] === 0) sawZero = true;
    else digit = CHINESE_DIGITS[char];
  }
  if (digit === null) return total;
  const isShort = !sawZero && lastUnit >= 100;
  return total + (isShort ? digit * (lastUnit / 10) : digit);
}

const CURRENCY_WORD = "元整|元|塊錢|塊|圓|台幣|臺幣|ntd?|twd";
// 分3期 after a price says how it is paid, not how many minutes.
const TERMS = String.raw`\s*(?:\d{1,2}|[一二三四五六七八九十]{1,2})\s*期`;
// Counters that make a number a quantity, a size, or a time. The lookaheads
// keep words such as 點心, 日用品 or 杯子 from being read as counters when
// speech runs into the next item without a pause ("早餐80點心50").
const COUNTER = [
  "ml", "l(?![a-z])", "cc", "kg", "g(?![a-z])", "gb", "公克", "公斤", "毫升", "公升", "克", "斤", "吋", "%", "％",
  "杯(?!子|麵)", "個", "份", "張(?!君雅)", "盒(?!餐)", "包(?!子|裹)", "瓶", "罐(?!頭)", "人(?!參|事)", "位", "顆",
  "片", "支(?!付)", "件", "雙", "號", "月(?!餅|租|票|費)", "日(?!用|本|式|常|月|圓|元|幣)", "點(?!心|數)", `分(?!期|${TERMS})`, "期(?!間|末|中)",
  "折", "度(?!假)", "樓", "次", "天(?!婦羅)", "晚(?!餐|上|飯|安)", "週", "年(?!糕|貨|費)", "歲", "小時", "碗", "盤", "串", "本(?!日)", "站", "集",
].join("|");

const ARABIC_AMOUNT = String.raw`(?:nt\$?|\$)?\s*(\d+(?:\.\d+)?)\s*(?:(萬|千|百)(\d{1,4}|[一二三四五六七八九](?![零〇一二兩三四五六七八九十百千萬]|${COUNTER}))?)?`;
const CHINESE_AMOUNT = "([一二兩三四五六七八九十][零〇一二兩三四五六七八九十百千萬]*)";

type Amount = { start: number; end: number; value: string };

function decimalText(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function arabicValue(digits: string, unit: string | undefined, tail: string | undefined): string {
  if (!unit) return decimalText(Number(digits));
  const scale = unit === "萬" ? 10_000 : CHINESE_UNITS[unit];
  // 3萬5 and 3萬五 are 35000 and 3萬5000 is 35000 as well.
  const place = tail?.length === 1 ? scale / 10 : 1;
  const extra = tail ? (CHINESE_DIGITS[tail] ?? Number(tail)) * place : 0;
  return decimalText(Number(digits) * scale + extra);
}

// 五毛 after 塊, and "35*2" for two of the same.
const DIMES = /^\s*([一二兩三四五六七八九\d])毛/u;
const TIMES = /^\s*(?:[*x×]|乘以?)\s*(\d{1,2})(?![\d.a-z])\s*[個份杯包瓶盒張件]?/iu;

// 五百多 and 一百塊有找 are said of about that much.
const ABOUT = /^\s*(?:多(?![肉益拿力芬喝])(?:塊錢|塊|元)?|左右|上下|出頭|有找|而已)/u;

// 五百八加一成服務費.
const SERVICE_FEE = /^\s*(?:[,，]\s*)?[再另外]?[加收](?:一成|10\s*%|10趴)的?(?:服務費)?/u;
const HALF_DOLLAR = /^半(?!價|糖|份|個|小時|年|天|斤|打|熟)/u;

const PLUS = /^\s*[+加]\s*(\d+(?:\.\d+)?)/u;

function withTail(text: string, amount: Amount): Amount {
  const about = ABOUT.exec(text.slice(amount.end));
  if (about) return { ...amount, end: amount.end + about[0].length };
  const fee = SERVICE_FEE.exec(text.slice(amount.end));
  if (fee) return { ...amount, end: amount.end + fee[0].length, value: String(Math.round(Number(amount.value) * 1.1)) };
  if (/[塊元]$/u.test(text.slice(amount.start, amount.end)) && HALF_DOLLAR.test(text.slice(amount.end))) return { ...amount, end: amount.end + 1, value: decimalText(Number(amount.value) + 0.5) };
  const more = PLUS.exec(text.slice(amount.end));
  if (more) return withTail(text, { ...amount, end: amount.end + more[0].length, value: decimalText(Number(amount.value) + Number(more[1])) });
  const dimes = DIMES.exec(text.slice(amount.end));
  if (dimes) return { ...amount, end: amount.end + dimes[0].length, value: decimalText(Number(amount.value) + (CHINESE_DIGITS[dimes[1]] ?? Number(dimes[1])) / 10) };
  const times = TIMES.exec(text.slice(amount.end));
  return times ? { ...amount, end: amount.end + times[0].length, value: decimalText(Number(amount.value) * Number(times[1])) } : amount;
}

const AMOUNT = new RegExp(String.raw`${ARABIC_AMOUNT}(\s*(?:${CURRENCY_WORD}))?|${CHINESE_AMOUNT}(\s*(?:${CURRENCY_WORD}))?`, "giu");
const COUNTED = new RegExp(String.raw`^\s*(?:${COUNTER})`, "iu");

/** 180元, unless the number is glued to a Latin word ("B12", "v2") and so names something. */
function arabicPrice(text: string, match: RegExpMatchArray & { index: number }): string {
  const [whole, digits, unit, tail] = match;
  const before = text.slice(0, match.index) + whole.slice(0, whole.search(/\d/u));
  if (/[a-z]\d*(?:\.\d*)?$/iu.test(before) && !/^(?:nt|\$)/iu.test(whole)) return "";
  return arabicValue(digits, unit, tail);
}

/**
 * A bare number word is a price only when it carries a unit ("一百二") or a
 * currency ("八塊"); 一 or 三 alone is part of a name.
 */
function spokenPrice(words: string, currency: string | undefined): string {
  if (!currency && !(words.length >= 2 && /[十百千萬]/u.test(words))) return "";
  return decimalText(chineseNumber(words) ?? 0);
}

function findAmounts(text: string): Amount[] {
  const amounts: Amount[] = [];
  for (const match of text.matchAll(AMOUNT)) {
    const start = match.index;
    const end = start + match[0].length;
    if (start < (amounts[amounts.length - 1]?.end ?? 0)) continue;
    const words = match[5] as string | undefined;
    const currency = words === undefined ? match[4] : match[6];
    if (!currency && COUNTED.test(text.slice(end))) continue;
    const value = words === undefined ? arabicPrice(text, match) : spokenPrice(words, currency);
    if (Number(value) > 0) amounts.push(withTail(text, { start, end, value }));
  }
  return amounts;
}

// --- Dates ------------------------------------------------------------------

function toIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftDays(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toIso(date);
}

function validDate(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

const DAY_MS = 86_400_000;

// A spoken date without a year is the closest one people log: usually in the
// past, at most a month ahead. In January, 12/31 is last year's.
function monthDayToIso(today: string, month: number, day: number): string | null {
  const now = new Date(`${today}T00:00:00`);
  const sameYear = validDate(now.getFullYear(), month, day);
  if (sameYear && sameYear.getTime() - now.getTime() <= 31 * DAY_MS) return toIso(sameYear);
  const previousYear = validDate(now.getFullYear() - 1, month, day);
  return previousYear ? toIso(previousYear) : null;
}

function dayOfMonthToIso(today: string, day: number): string | null {
  const now = new Date(`${today}T00:00:00`);
  const thisMonth = validDate(now.getFullYear(), now.getMonth() + 1, day);
  if (thisMonth && thisMonth <= now) return toIso(thisMonth);
  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = validDate(previous.getFullYear(), previous.getMonth() + 1, day);
  return lastMonth ? toIso(lastMonth) : null;
}

/** 上個月 20 號, which may be nearer to today than 20 號 alone would be. */
function dayInMonthToIso(today: string, monthsAgo: number, day: number): string | null {
  const now = new Date(`${today}T00:00:00`);
  const month = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
  const date = validDate(month.getFullYear(), month.getMonth() + 1, day);
  return date ? toIso(date) : null;
}

const WEEKDAYS: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

function weekdayToIso(today: string, prefix: string, weekday: string): string {
  const now = new Date(`${today}T00:00:00`);
  const current = now.getDay() === 0 ? 7 : now.getDay();
  let offset = WEEKDAYS[weekday] - current;
  // 週五 without a prefix is the last one, and never one still to come.
  if (prefix.startsWith("上") || (!prefix && offset > 0)) offset -= 7;
  return shiftDays(today, offset);
}

const DAY_WORDS: ReadonlyArray<[RegExp, number]> = [
  [/大前天/u, -3],
  [/前天/u, -2],
  [/昨天|昨日|昨晚|昨夜/u, -1],
  [/今天|今日|今早|今晚/u, 0],
  [/明天/u, 1],
];
const NUMBER_WORD = String.raw`(?:\d{1,2}|[一二三四五六七八九十]{1,3})`;

function numberWord(value: string): number {
  return /^\d+$/.test(value) ? Number(value) : chineseNumber(value) ?? 0;
}

type FoundDate = { start: number; end: number; date: string; matched: string };

function datePatterns(today: string): ReadonlyArray<[RegExp, (match: RegExpExecArray) => string | null]> {
  return [
    [/(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/u, (m) => {
      const date = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
      return date ? toIso(date) : null;
    }],
    [new RegExp(String.raw`(${NUMBER_WORD})\s*月\s*(${NUMBER_WORD})\s*(?:日|號)?`, "u"), (m) => monthDayToIso(today, numberWord(m[1]), numberWord(m[2]))],
    [/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/u, (m) => monthDayToIso(today, Number(m[1]), Number(m[2]))],
    [new RegExp(String.raw`(?<!上)(上|這|本)個?月的?\s*(${NUMBER_WORD})\s*(?:日|號)(?!出口|線|餐)`, "u"), (m) => dayInMonthToIso(today, m[1] === "上" ? 1 : 0, numberWord(m[2]))],
    [/([上這本]個?)?(?:週|周|星期|禮拜)([一二三四五六日天])(?!用品)/u, (m) => weekdayToIso(today, m[1] ?? "", m[2])],
    [new RegExp(String.raw`(${NUMBER_WORD})\s*號(?!出口|線|餐)`, "u"), (m) => dayOfMonthToIso(today, numberWord(m[1]))],
    ...DAY_WORDS.map(([pattern, days]): [RegExp, () => string] => [pattern, () => shiftDays(today, days)]),
  ];
}

/** The leftmost date in the text; a more specific pattern wins a tie. */
export function findDate(text: string, today: string): FoundDate | null {
  let best: FoundDate | null = null;
  for (const [pattern, resolve] of datePatterns(today)) {
    const match = pattern.exec(text);
    const date = match ? resolve(match) : null;
    if (!match || !date || (best && best.start <= match.index)) continue;
    best = { start: match.index, end: match.index + match[0].length, date, matched: match[0] };
  }
  return best;
}

// Dates hold digits (7/25) and number words (二十五號), so each one is swapped
// for a mark before the amounts are read and looked up again afterwards.
const FIRST_DATE_MARK = 0xf000;

/** 今早 and 昨晚 carry a time of day as well, which later picks the meal. */
function timeOfDayIn(said: string): string {
  if (/[晚夜]$/u.test(said)) return "晚上";
  return said.endsWith("早") ? "早上" : "";
}

function markDates(text: string, today: string): { text: string; dates: string[] } {
  const dates: string[] = [];
  let rest = text;
  let output = "";
  for (let found = findDate(rest, today); found; found = findDate(rest, today)) {
    output += `${rest.slice(0, found.start)}${String.fromCodePoint(FIRST_DATE_MARK + dates.length)}${timeOfDayIn(found.matched)}`;
    dates.push(found.date);
    rest = rest.slice(found.end);
  }
  return { text: output + rest, dates };
}

// --- Words ------------------------------------------------------------------

type MealSlot = "早餐" | "午餐" | "晚餐";

const MEAL_TIME_WORDS: ReadonlyArray<[RegExp, MealSlot]> = [
  [/早上|上午|今早|早晨/u, "早餐"],
  [/中午/u, "午餐"],
  [/傍晚|晚上|今晚|昨晚|昨夜|半夜|凌晨/u, "晚餐"],
];
const CLOCK_TIME = /(?:[一二兩三四五六七八九十]{1,3}|\d{1,2})點(?:半|多|(?:[一二三四五十]{1,3}|\d{1,2})分?)?(?![心數餐])/gu;
const TIME_WORDS = /早上|上午|今早|早晨|中午|下午(?!茶)|傍晚|晚上|今晚|昨晚|半夜|凌晨|剛[剛才]/gu;
const withoutTimes = (text: string) => text.replace(CLOCK_TIME, " ").replace(TIME_WORDS, " ");

export const KNOWN_SHOPS = [
  "全聯福利中心", "全聯", "7-ELEVEN", "7-11", "711", "小七", "全家", "萊爾富", "OK超商", "家樂福", "好市多", "Costco", "大潤發", "美廉社",
  "麥當勞", "肯德基", "摩斯漢堡", "漢堡王", "必勝客", "達美樂", "星巴克", "路易莎", "cama", "五十嵐", "50嵐", "清心", "可不可", "85度C",
  "迷客夏", "麻古茶坊", "大苑子", "茶湯會", "龜記", "得正", "萬波", "春水堂", "石二鍋", "築間",
  "八方雲集", "四海遊龍", "三商巧福", "鼎泰豐", "一蘭", "一風堂", "壽司郎", "藏壽司", "爭鮮", "薩莉亞",
  "蝦皮", "momo", "PChome", "博客來", "誠品", "寶雅", "屈臣氏", "康是美", "IKEA", "無印良品", "Uniqlo", "大創",
  "早餐店", "早午餐店", "便當店", "飲料店", "麵包店", "水果店", "五金行", "文具店",
  "Uber Eats", "foodpanda", "中油", "台塑", "台灣高鐵",
];

const FOOD_WORDS = [
  /麥當勞|肯德基|摩斯|漢堡王|必勝客|達美樂|薩莉亞|鼎泰豐|八方雲集/u,
  /四海遊龍|三商巧福|爭鮮|藏壽司|一蘭|一風堂|uber\s*eats|foodpanda/iu,
  /[麵餐鍋粥餃湯食]|飯(?!店)|包子|饅頭|便當|壽司|三明治|吐司|蘿蔔糕|蛋餅|燒餅|油條|豆漿/u,
  /漢堡|薯條|炸雞|雞排|牛排|披薩|沙拉|滷味|小吃|關東煮|熱狗|義大利|咖哩|燒烤/u,
  /pizza|breakfast|lunch|dinner|noodle|rice/iu,
];
const DRINK_WORDS = [
  /星巴克|路易莎|cama|五十嵐|50嵐|迷客夏|麻古|大苑子|龜記|得正|萬波|清心|可不可|85度c/iu,
  /茶|咖啡|拿鐵|美式|烏龍|飲料|珍奶|果汁|牛奶|鮮奶|優酪乳|可樂|啤酒|手搖|coffee|latte|tea/iu,
];
const SNACK_WORDS = /點心|蛋糕|麵包|餅乾|甜點|冰淇淋|巧克力|零食|下午茶|豆花|雞蛋糕|snack|cake/iu;

type CategoryRule = { pattern: RegExp; candidates: readonly string[] };

const EXPENSE_RULES: readonly CategoryRule[] = [
  { pattern: /早午餐/u, candidates: ["早午餐", "早餐", "飲食"] },
  { pattern: /早餐|早飯|breakfast/iu, candidates: ["早餐", "飲食"] },
  { pattern: /午餐|午飯|中餐|lunch/iu, candidates: ["午餐", "飲食"] },
  { pattern: /宵夜|消夜/u, candidates: ["宵夜", "晚餐", "飲食"] },
  { pattern: /晚餐|晚飯|dinner/iu, candidates: ["晚餐", "飲食"] },
  { pattern: /手續費/u, candidates: ["手續費"] },
  { pattern: /捷運|公車|客運|計程車|小黃|uber(?!\s*eats)|高鐵|[台臺]鐵|火車|機票|車票|taxi|悠遊卡|一卡通/iu, candidates: ["交通"] },
  { pattern: /停車|加油|油錢|過路費|通行費|etag|\betc\b|洗車|車貸|共享單車|youbike|機車|租車|parking|中油|台塑/iu, candidates: ["交通"] },
  { pattern: /掛號|看醫生|診所|醫院|牙醫|看牙|藥|口罩|ok繃|維他命|健檢/iu, candidates: ["醫藥", "醫療"] },
  { pattern: /電影|遊戲|ktv|唱歌|netflix|spotify|youtube|演唱會|展覽|門票|桌遊|disney|movie|game/iu, candidates: ["娛樂"] },
  { pattern: /chatgpt|claude|gemini|copilot|openai/iu, candidates: ["AI", "訂閱"] },
  { pattern: /登山|山屋|爬山/u, candidates: ["登山", "娛樂"] },
  { pattern: /禮物|紅包|禮金|花束|白包|gift/iu, candidates: ["禮物"] },
  { pattern: /手機殼|手機|電腦|筆電|耳機|充電|滑鼠|鍵盤|螢幕|硬碟|iphone|ipad|記憶卡|switch|ps\s?[345]/iu, candidates: ["電子"] },
  { pattern: /原子筆|鉛筆|筆記本|文具|影印|列印|膠帶/u, candidates: ["文具", "學習"] },
  { pattern: /書|課程|學費|補習|講義|考試|報名費/u, candidates: ["學習"] },
  { pattern: /[鞋襪]/u, candidates: ["鞋襪", "服飾"] },
  { pattern: /衣|褲|外套|裙|帽子|內衣|uniqlo/iu, candidates: ["服飾"] },
  { pattern: /洗衣|清潔|洗碗精|垃圾袋|漂白水|拖把|抹布|洗潔/u, candidates: ["清潔", "日用"] },
  { pattern: /房租|租金|房貸|rent/iu, candidates: ["租賃", "居家", "房租"] },
  { pattern: /水費|電費|瓦斯|管理費|網路費|電話費|月租/u, candidates: ["居家", "帳單", "日用"] },
  { pattern: /郵局|寄件|郵資|運費|包裹/u, candidates: ["郵費", "日用"] },
  { pattern: /水果|香蕉|蘋果|芭樂|西瓜|葡萄|橘子|草莓/u, candidates: ["水果", "飲食", "日用"] },
  { pattern: /衛生紙|洗髮|沐浴|牙[膏刷]|日用|生活用品|電池|燈泡|理髮|剪頭?髮/u, candidates: ["日用", "居家"] },
  { pattern: /買菜|雞蛋|雜貨|[豬雞]肉|[青蔬]菜|全聯|家樂福|好市多|costco|大創|寶雅|屈臣氏|康是美|ikea/iu, candidates: ["日用", "居家"] },
];

const INCOME_RULES: readonly CategoryRule[] = [
  { pattern: /薪水|薪資|發薪|月薪|salary/iu, candidates: ["薪資"] },
  { pattern: /利息|股利|配息/u, candidates: ["利息"] },
  { pattern: /零用/u, candidates: ["零用錢"] },
  { pattern: /紅包/u, candidates: ["紅包", "禮物"] },
  { pattern: /報銷|報帳|代墊/u, candidates: ["報銷"] },
  { pattern: /獎學金/u, candidates: ["獎學金", "獎勵"] },
  { pattern: /獎金|中獎|年終|彩券|樂透|刮刮樂|發票/u, candidates: ["獎勵"] },
  { pattern: /補助|津貼/u, candidates: ["補助"] },
  { pattern: /退款|退費/u, candidates: ["退款收入"] },
];

// Money that came back or was lent to the user, and money still to come back.
const MONEY_BACK = [
  // 小明還我, 他退給我, 小明還錢 and 收到小明還的錢.
  /還給?我|退給?我/u,
  /^\s*[^\s我還給跟向幫]{1,6}還錢\s*$|^\s*(?:收到)?[^\s我還]{1,6}還[了的]錢?\s*$/u,
  /退款(?!手續費|給(?!我))|退[費還回]/u,
  /退貨(?!運費|手續費|的?運費)/u,
  /(?<![後撤倒])退(?:了|掉了?)\s*$/u,
  /退了?(?:稅|押金|保證金|訂金)|(?:押金|保證金|訂金)退/u,
  // 跟爸爸借 and 爸爸借我.
  /[跟向找][^借]{1,6}借[了錢]?\s*$/u,
  /^\s*[^借]{1,6}借給?我/u,
];
const NOT_YET = /欠我|(?:要|會|再|得|應該|記得|沒|欠).{0,4}還給?我/u;
const GIVEN = /^\s*[^\s我]{1,6}(?:給|包給|轉給|匯給)我的?(?:$|\s|.{0,4}(?:紅包|錢|零用|獎|薪|費|禮金))/u;
// 公司付的薪水 and 老闆付我加班費 come in, whoever is said to pay.
const PAID_ME = /(?:老闆|公司|客戶|主管)[付給發匯]了?(?:給?我|的?(?:薪|獎|加班費|津貼))/u;
const SOLD = /賣掉|賣了|賣出|^\s*賣(?!場)/u;
// 給小孩零用錢 and 付員工薪水 use income words for money going out.
const PAID_TO = [
  /[給付](?![我款]).{1,6}(?:零用錢|薪水|薪資|獎金|紅包)/u,
  /(?:零用錢|薪水|薪資|獎金|紅包)\s*給(?!我)/u,
  /(?:小孩|孩子|兒子|女兒|弟弟|妹妹)的?零用錢/u,
];
const INCOME_WORDS = [
  /薪水|薪資|發薪|月薪|獎金|年終|零用錢|獎學金|利息|股利|配息|salary|income/iu,
  /報銷|收入|收到|進帳|入帳|撿到|賺|報帳(?:的錢)?(?:下來|撥款|核發)/u,
  /中獎|發票中|中了?大?(?:彩券|樂透|刮刮樂|發票)/u,
];

const saysAny = (patterns: readonly RegExp[], text: string) => patterns.some((pattern) => pattern.test(text));

/** Whether the words are those of money earned, and not of paying somebody else's. */
function isEarned(text: string): boolean {
  return saysAny(INCOME_WORDS, text) && !saysAny(PAID_TO, text);
}

export const FALLBACK_EXPENSE_CATEGORY = "其他";
export const FALLBACK_INCOME_CATEGORY = "其他收入";

function pickCategory(candidates: readonly string[], categories: readonly string[]): string {
  for (const candidate of candidates) {
    const match = categories.find((category) => category.toLocaleLowerCase() === candidate.toLocaleLowerCase());
    if (match) return match;
  }
  return "";
}

function mealSlotFor(text: string, hour: number): MealSlot {
  for (const [pattern, slot] of MEAL_TIME_WORDS) if (pattern.test(text)) return slot;
  if (/下午/u.test(text)) return "午餐";
  if (hour >= 4 && hour < 11) return "早餐";
  return hour >= 11 && hour < 16 ? "午餐" : "晚餐";
}

function historyCategory(context: LocalParseContext, itemName: string, counterparty: string): string {
  const same = (left: string, right: string) => Boolean(left) && left.toLocaleLowerCase() === right.toLocaleLowerCase();
  const history = context.history ?? [];
  const entry = history.find((candidate) => same(itemName, candidate.itemName))
    ?? (itemName ? undefined : history.find((candidate) => same(counterparty, candidate.counterparty)));
  return entry ? pickCategory([entry.category], context.categories) : "";
}

/** Guesses a category; `stated` means the user said the category itself. */
export function categorize(text: string, isIncome: boolean, itemName: string, counterparty: string, context: LocalParseContext): { category: string; stated: boolean } {
  const { categories } = context;
  const named = [...categories]
    .filter((category) => category.length >= 2 && text.toLocaleLowerCase().includes(category.toLocaleLowerCase()) && !/^[a-z]+$/iu.test(category))
    .sort((a, b) => b.length - a.length)[0];
  if (named) return { category: named, stated: true };
  if (isIncome) {
    const rule = INCOME_RULES.find(({ pattern }) => pattern.test(text));
    return { category: pickCategory([...(rule?.candidates ?? []), FALLBACK_INCOME_CATEGORY], categories), stated: false };
  }
  const remembered = historyCategory(context, itemName, counterparty);
  if (remembered) return { category: remembered, stated: false };
  const rule = EXPENSE_RULES.find(({ pattern }) => pattern.test(text));
  const fromRule = rule ? pickCategory(rule.candidates, categories) : "";
  if (fromRule) return { category: fromRule, stated: false };
  const slot = mealSlotFor(text, context.hour ?? 12);
  const eating = /[吃喝]/u.test(text);
  let candidates: string[] = [];
  if (SNACK_WORDS.test(text)) candidates = ["點心", "飲食", slot];
  else if (saysAny(DRINK_WORDS, text)) candidates = ["飲料", "飲食", slot];
  else if (saysAny(FOOD_WORDS, text) || eating) candidates = [slot, "飲食"];
  return { category: pickCategory([...candidates, FALLBACK_EXPENSE_CATEGORY], categories), stated: false };
}

/** The category the words of a form point to, or nothing when they say too little. */
export function guessCategory(itemName: string, counterparty: string, context: Pick<LocalParseContext, "categories" | "history" | "hour">): string {
  const text = `${counterparty} ${itemName}`.trim();
  if (text.length < 2) return "";
  const { category } = categorize(text, false, itemName.trim(), counterparty.trim(), { ...context, accounts: [], today: "" });
  return category === FALLBACK_EXPENSE_CATEGORY ? "" : category;
}

// --- Accounts ---------------------------------------------------------------

type AccountMention = { name: string; index: number; length: number; destination: boolean };

const PAYMENT_NAME = /卡|現金|錢包|pay|銀行|郵政|帳戶|街口/iu;
/** A name that means paying wherever it stands. 玉山 and 上海 are places as well. */
function namesPayment(name: string): boolean {
  return PAYMENT_NAME.test(name) || [...banksIn(plainName(name))].some((bank) => !["郵局", "玉山", "上海", "將來", "遠銀", "彰銀"].includes(bank));
}

export function accountMentions(text: string, accounts: LocalParseContext["accounts"], transfer: boolean): AccountMention[] {
  const mentions: AccountMention[] = [];
  const names = accounts.map((account) => account.name).filter((name) => name.trim().length >= 2).sort((a, b) => b.length - a.length);
  const lower = text.toLocaleLowerCase();
  for (const name of names) {
    const index = plainName(lower).indexOf(plainName(name).toLocaleLowerCase());
    if (index === -1 || mentions.some((other) => index < other.index + other.length && other.index < index + name.length)) continue;
    const before = text.slice(0, index);
    const after = text.slice(index + name.length);
    // 買悠遊卡 buys the card itself.
    if (!transfer && /(?:買|辦|補辦)\s*$/u.test(before)) continue;
    const marked = /[用刷從以拿]\s*$/u.test(before) || /^\s*(?:付|支付|刷|結帳|領|扣|提|轉|匯|存|(?:信用|金融|簽帳)?卡(?![片套通]))/u.test(after);
    if (!transfer && !marked && !namesPayment(name)) continue;
    mentions.push({ name, index, length: name.length, destination: /[到給入進至存]\s*$/u.test(before) || /^\s*存款/u.test(after) });
  }
  return mentions.sort((a, b) => a.index - b.index);
}

// "刷卡" and "付現" name a kind of account rather than an account.
function impliedAccount(text: string, accounts: LocalParseContext["accounts"]): { name: string; phrase: RegExp } | null {
  const kinds: ReadonlyArray<[RegExp, (name: string) => boolean]> = [
    [/刷(?:信用)?卡|用?信用卡付?/u, isCreditCard],
    [/付現金?|用現金付?|現金付/u, (name) => /現金|錢包|cash|wallet/iu.test(name)],
  ];
  for (const [phrase, isKind] of kinds) {
    if (!phrase.test(text)) continue;
    const account = accounts.find(({ name }) => isKind(name));
    if (account) return { name: account.name, phrase };
  }
  return null;
}

// A way to pay that is none of the user's accounts. It says nothing about what was bought.
const WALLET = String.raw`(?:line|apple|google|samsung|台灣|臺灣|pi)\s*(?:pay|拍錢包)|街口(?:支付)?|全支付|全盈\+?\s*pay|悠遊付|icash\s*pay|橘子支付|歐付寶`;
const WALLET_PHRASE = new RegExp(String.raw`[用刷以]\s*(${WALLET})\s*(?:付款|支付|付|結帳)?[的了]?|(${WALLET})\s*(?:付款|支付|付|結帳)[的了]?`, "iu");

function removeAccount(text: string, mention: AccountMention): string {
  const before = text.slice(0, mention.index).replace(/(?:用|刷|從|以|拿|到|給|存進|存入|入|進|至)\s*$/u, " ");
  const after = text.slice(mention.index + mention.length).replace(/^\s*(?:信用|金融|簽帳)?卡(?![片套通])/u, " ").replace(/^\s*(?:支付|付款|付|刷卡?|結帳|扣款|扣)[的了]?/u, " ");
  return `${before} ${after}`;
}

// --- Description ------------------------------------------------------------

const LEADING_FILLER = [
  /^(?:[花付點叫坐]了|[繳喝搭]了?|買(?!.送.)了?|吃(?!到飽)了?|去(?=[吃喝買看逛搭繳]))/u,
  /^(?:然後|還有|另外|再來|接著|加上|外加|加(?=飲料|咖啡|湯|甜點)|剛[剛才]|這個月|本月)/u,
  /^(?:忘[記了]記[的了]?|漏記的?|補記|總共|一共|大概|大約|差不多)/u,
  /^[我又了的是\s+/=,、。．.:：;；-]/u,
];
// What a phrase can end in without it being part of the name, longer ones first.
const TRAILING_FILLER = [
  /我?先?(?:[花付]了|[付出]的)$/u,
  /總共$|一共$|自動(?:扣款|扣繳|轉帳)$|每個?人$|(?<=\S)一人$|(?<=\S)AA制?$/u,
  /大概$|大約$|差不多$|不到$|將近$|出了$|用了$|價格$/u,
  /(?<=\S\s*)每期$|(?<=貨)退$|(?<=[餐飯])吃$/u,
  /(?<=房租|管理費|學費)\s*轉帳$/u,
  // 花 is spending after a meal, and part of the name in 爆米花 and 豆花.
  /(?<![米豆棉雪鮮蔥椒蓮買送櫻菊桂蘭插])花$|(?<!支)付$|(?<=\S)我$|(?<=\s)都$/u,
  /[共要是的了\s+/=,、。．.:：;；$-]$/u,
];

/** Takes the fillers off one at a time: one rule for all of them would try every way to divide 付了付了付了. */
function withoutFillers(text: string, fillers: readonly RegExp[]): string {
  let rest = text;
  for (;;) {
    const filler = fillers.find((rule) => rule.test(rest));
    if (!filler) return rest;
    rest = rest.replace(filler, "");
  }
}

function cleanDescription(text: string): string {
  const collapsed = text.replace(/\s+/gu, " ").trim();
  const withoutTail = withoutFillers(collapsed, TRAILING_FILLER);
  const withoutHead = withoutFillers(withoutTail, LEADING_FILLER);
  // 買菜 and 吃飯 lose their meaning without the verb.
  return withoutHead.length >= 2 || withoutTail.length < 2 ? withoutHead.trim() : withoutTail.replace(/^(?:[我的了\s]|大概|大約|差不多|總共|一共|[花付]了?)+(?=.{2})/u, "").trim();
}

function splitPartyAndItem(description: string, shops: readonly string[]): { counterparty: string; itemName: string } {
  const companion = /^[和跟與](.{1,8}?)(?:一起)?去?([吃喝買看唱搭])了?(.+)$/u.exec(description);
  if (companion) {
    const what = cleanDescription(companion[3]);
    // 唱歌 and 看病 lose their meaning without the verb.
    return { counterparty: cleanDescription(companion[1]), itemName: what.length < 2 ? `${companion[2]}${what}` : what };
  }
  const place = /^[在去](.{1,12}?)玩?(?:買|吃|喝|看|繳|付|用|(?<=在.{1,12})加)了?(.+)$/u.exec(description);
  if (place) return { counterparty: cleanDescription(place[1]), itemName: cleanDescription(place[2]) };
  const kind = /^((?![去到幫給在]).{0,6}?(?:店|藥局|郵局|超市|市場|夜市|百貨))[買吃喝]了?(.{2,})$/u.exec(description);
  if (kind && !/^[買吃喝]/u.test(kind[1])) return { counterparty: kind[1], itemName: cleanDescription(kind[2]) };
  const text = description.replace(/^在/u, "");
  const lower = text.toLocaleLowerCase();
  const shop = [...shops].sort((a, b) => b.length - a.length).find((name) => lower.startsWith(name.toLocaleLowerCase()));
  if (shop) return { counterparty: text.slice(0, shop.length), itemName: cleanDescription(text.slice(shop.length)) };
  // 牛奶 89, 吐司 45 全聯 names the shop last.
  const after = [...shops].sort((a, b) => b.length - a.length).find((name) => lower.endsWith(` ${name.toLocaleLowerCase()}`));
  if (after) return { counterparty: text.slice(-after.length), itemName: cleanDescription(text.slice(0, -after.length)) };
  return { counterparty: "", itemName: text.replace(/^去?加油站加.{0,6}$/u, "加油") };
}

// Who the money went to or came from, when it is money lent, borrowed or paid back.
const BETWEEN_PEOPLE: ReadonlyArray<[RegExp, string]> = [
  [/^(.{1,6}?)還給?我(?:錢|的錢)?$/u, "還錢"],
  [/^(.{1,6}?)還給?我(.{2,})$/u, ""],
  [/^(?:收到)?([^還]{1,6})還[了的]錢?$/u, "還錢"],
  [/^([^我還給跟向幫]{1,6})還錢$/u, "還錢"],
  [/^(.{1,6}?)(?:給|包給|轉給|匯給)我的?(紅包|零用錢|獎金|生活費|禮金)?$/u, ""],
  [/^還錢給(.{1,6})$/u, "還錢"],
  [/^還給?(?!款|債|卡|信用|錢$|書|要|是|需|.?貸)(.{1,4}?)(?:錢|的錢)?$/u, "還錢"],
  [/^借[給了]?(?!款|書|錢|車|用|閱|給我|我)(.{1,4}?)錢?$/u, "借出"],
  [/^[跟向找](.{1,6}?)借(?:了|錢|了錢)?$/u, "借入"],
  [/^(.{1,6}?)借給?我錢?$/u, "借入"],
  [/^給(爸媽|爸爸|媽媽|老爸|老媽|父母|老婆|老公|太太|先生|家人|房東|小孩)(.{2,})$/u, ""],
];

function betweenPeople(text: string): { counterparty: string; itemName: string } | null {
  const said = text.replace(/\s+/gu, "").replace(/^我/u, "");
  for (const [pattern, name] of BETWEEN_PEOPLE) {
    const match = pattern.exec(said);
    if (match) return { counterparty: match[1], itemName: name || cleanDescription(match[2] ?? "") };
  }
  return null;
}

/** 晚餐四個人 is a dinner, however many came. */
const PEOPLE = /(?:[兩二三四五六七八九十]|\d{1,2})個?人(?:份|一起)?$/u;

// "午餐牛肉麵" is lunch, and the thing bought is the noodles.
function dropMealPrefix(itemName: string): string {
  const rest = cleanDescription(itemName.replace(/^(?:早午餐|早餐|午餐|晚餐|宵夜|消夜|早飯|午飯|晚飯|中餐)/u, ""));
  if (rest !== itemName && PEOPLE.test(rest)) return itemName.replace(PEOPLE, "").trim();
  return rest.length >= 2 ? rest : itemName;
}

// --- Entries ----------------------------------------------------------------

// `meal` is the one named earlier in the same breath: 早餐蛋餅 30 豆漿 25.
type Entry = { text: string; amount: string; meal?: MealSlot; note?: string };

const MEAL_HOURS: Record<MealSlot, number> = { 早餐: 8, 午餐: 12, 晚餐: 19 };

const MEAL_NAMES: ReadonlyArray<[RegExp, MealSlot]> = [[/早餐|早飯/u, "早餐"], [/午餐|午飯|中餐/u, "午餐"], [/晚餐|晚飯/u, "晚餐"]];

function mealIn(text: string): MealSlot | undefined {
  return [...MEAL_NAMES, ...MEAL_TIME_WORDS].find(([pattern]) => pattern.test(text))?.[1];
}

// 每個月 says when, not what. The app asks before it records the next one,
// because a sentence about a habit is not an order to write entries unseen.
const REPEATS: readonly (readonly [RegExp, RepeatEvery])[] = [
  [/每[兩二2]個?月|隔月|every (?:two|other) months?/iu, "two-months"],
  [/每[三3]個月|每一?季|季繳|every quarter|quarterly/iu, "quarter"],
  [/每[六6]個月|每半年|半年繳|every (?:half year|six months)/iu, "half-year"],
  [/每一?年|年繳|every year|yearly/iu, "year"],
  [/每[個一]?(?:週|周|星期|禮拜)|every week|weekly/iu, "week"],
  [/每[個一]?月|月繳|every month|monthly/iu, "month"],
];

/** The words that say how often, and the text without them. */
function spokenRepeat(text: string): { every?: RepeatEvery; rest: string } {
  for (const [words, every] of REPEATS) {
    const said = words.exec(text);
    if (said) return { every, rest: `${text.slice(0, said.index)} ${text.slice(said.index + said[0].length).replace(/^(?:都要|都會|都|固定|會(?!費)|要|[繳付交]一次|一次)/u, "")}` };
  }
  return { rest: text };
}

const CLAUSE_BREAK = /[,，、。;；\n]+|然後|還有|另外|再來是?/u;
const TOTAL_ONLY = /^(?:總共|一共|共|合計|總計|加起來)+$/u;

function hasWords(text: string): boolean {
  return cleanDescription(text).length > 0;
}

const COUNT = String.raw`([兩二三四五六七八九十]|\d{1,2})`;
const PIECES = "[杯個份盒包瓶罐顆片支件雙碗盤串張本條]";
const EACH_OF = String.raw`(?:各|每\3|一\3|單價)`;

// 三個便當各 80 and 兩杯咖啡一杯 60 give the price of one of them.
const EACH = new RegExp(String.raw`^(.*?)${COUNT}\s*(${PIECES})(.+?)\s*${EACH_OF}$`, "u");
// 電影票兩張各 320.
const EACH_AFTER = new RegExp(String.raw`^(.+?)${COUNT}\s*(${PIECES})\s*${EACH_OF}$`, "u");
// 一瓶牛奶 89 買兩瓶.
const EACH_THEN = new RegExp(String.raw`^[一1]\s*(${PIECES})(.+?)\s*買了?${COUNT}\s*\1$`, "u");
// 水果一斤 60 買兩斤.
const EACH_NAMED_THEN = new RegExp(String.raw`^(.+?)[一1]\s*(公斤|斤|${PIECES})\s*買了?${COUNT}\s*\2$`, "u");
const HALF = [
  // 唱歌 2500 我出一半, and 一半是我出的.
  /我只?(?:出|付|分攤)了?一半$|一半是?我[出付]的?$/u,
  // 小明付一半, and 跟小明一人一半.
  /(?<!我)[跟和]?[^\s我跟和]{1,4}[出付]了?一半$/u,
  /(?:我?[跟和][^\s我]{1,4})?一人一半$/u,
];

// 三個人吃燒肉 2400 平分.
const SPLIT = /平均分攤|平均分|平分|均分|對分/u;
const WITH_ONE = /我?[跟和][^\s我跟和]{1,4}$/u;
const HEADCOUNT = /([兩二三四五六七八九十]|\d{1,2})個?人(?:一起)?/u;

function withQuantity(entry: Entry): Entry {
  const said = entry.text.trim();
  const people = entry.amount && SPLIT.test(said) ? HEADCOUNT.exec(said) : null;
  if (people) {
    const share = Number(entry.amount) / (chineseNumber(people[1]) ?? Number(people[1]));
    return { ...entry, text: said.replace(SPLIT, "").replace(people[0], ""), amount: decimalText(share >= 10 ? Math.round(share) : share), note: `${people[0]}平分，全部 ${entry.amount}` };
  }
  const half = entry.amount ? HALF.find((words) => words.test(said)) : undefined;
  if (half) return { ...entry, text: said.replace(half, ""), amount: decimalText(Number(entry.amount) / 2), note: `我出一半，全部 ${entry.amount}` };
  const withOne = entry.amount && SPLIT.test(said) ? said.replace(SPLIT, "").trim() : "";
  if (WITH_ONE.test(withOne)) return { ...entry, text: withOne.replace(WITH_ONE, ""), amount: decimalText(Math.round(Number(entry.amount) / 2)), note: `兩個人平分，全部 ${entry.amount}` };
  const several = EACH_THEN.exec(said);
  if (several && entry.amount) return { ...entry, text: `${several[3]}${several[1]}${several[2]}`, amount: decimalText(Number(entry.amount) * (chineseNumber(several[3]) ?? Number(several[3]))) };
  const weighed = EACH_NAMED_THEN.exec(said);
  if (weighed && entry.amount) return { ...entry, text: `${weighed[1]}${weighed[3]}${weighed[2]}`, amount: decimalText(Number(entry.amount) * (chineseNumber(weighed[3]) ?? Number(weighed[3]))) };
  const each = EACH.exec(entry.text.trim()) ?? EACH_AFTER.exec(entry.text.trim());
  if (!each || !entry.amount) return entry;
  const count = chineseNumber(each[2]) ?? Number(each[2]);
  return { ...entry, text: each.slice(1).join(""), amount: decimalText(Number(entry.amount) * count) };
}

const MISSPOKEN = /^(?:[啊喔欸呃是]|不對|[說講打]錯了?|錯了|更正|應該|改成)+$/u;

const CHANGE = /^(?:找零?|找回|找我|找錢)$/u;
const FULL_PRICE = /(?:原價|定價|標價)$/u;
const REAL_PRICE = /^(?:特價後?|折扣後?|打折後?|打完折|折後|實付|只要|優惠價)(?:的?(.{2,}))?$/u;
// 用折價券省 50 and 便宜了 50 is money that stayed in the pocket.
const SAVED = /^(.*?)[用有]?(?:折價券|優惠券|折扣碼|會員)?(?:省|便宜)了?$/u;
// 停車費 60 一小時共 120 says the price of one, and then what was paid.
const TOTAL_OF_SEVERAL = /^(?:(?:[一二兩三四五六七八九十每]|\d{1,2})個?(?:小時|[杯份瓶盒包張人天次晚]))?[總一]?共$/u;

// 爸爸付的, 公司出 and 同事請喝咖啡 cost the user nothing.
const PAYER = String.raw`爸媽|爸爸|媽媽|老爸|老媽|爺爺|奶奶|阿公|阿嬤|哥哥|姊姊|姐姐|弟弟|妹妹|老公|老婆|男朋友|女朋友|男友|女友|朋友|同學|同事|主管|老闆|經理|公司|家人|對方|他們?|她|阿[^\s]|小[^\s吃時費孩菜籠七黃]`;
const THEY_PAID = new RegExp(String.raw`(?<![給幫替請])(${PAYER})(?:幫我|幫忙|全部|都)?(?:(?:付|出|買單|請客|請)(?:的|了|錢|\s)*$|請(?:我們?|大家)?(?:吃|喝))`, "u");
const THEIR_PART = new RegExp(`^(?:${PAYER})(?:幫我)?(?:付|出)了?$`, "u");

/** Who paid in the user's place, when that is what the sentence says. */
export function paidBySomeoneElse(sentence: string): string {
  const said = sentence.normalize("NFKC").replace(/[\d,.$元塊。!]+/gu, " ").trim();
  return THEY_PAID.exec(said)?.[1] ?? "";
}
const MY_SHARE = [
  // 平分每人付, 我只出了我的部分, 我的那份 and 平均一人.
  /[分攤].{0,4}(?:我|一人|每人|一個人)(?:出|付|要付|攤)?$/u,
  /^我(?:只|自己)?[付出]了?(?:我|自己)?的?(?:部[分份]|那份)?$/u,
  /^我的(?:部[分份]|那份)?$|^(?:平均)?(?:一人|每人|一個人)$/u,
];

const EACH_PERSON = /(?:每個?人|一個?人)$/u;
const PAID_FOR_ALL = /^[^先]*先.*[付出刷墊]/u;

/**
 * What a price can say about the entry before it. Each rule changes that entry
 * and answers true, or leaves it alone when the words mean something else.
 */
const CORRECTIONS: ReadonlyArray<(last: Entry, entry: Entry, said: string, isFirst: boolean) => boolean> = [
  // 飲料 60 不對是 50.
  (last, entry, said) => {
    if (!MISSPOKEN.test(said) || !/不對|錯|更正|改成/u.test(said)) return false;
    last.amount = entry.amount || last.amount;
    return true;
  },
  // 停車付 100 找 20.
  (last, entry, said) => {
    if (!CHANGE.test(said) || Number(entry.amount) >= Number(last.amount)) return false;
    last.amount = decimalText(Number(last.amount) - Number(entry.amount));
    return true;
  },
  // 外套原價 900 特價 600.
  (last, entry, said) => {
    const real = FULL_PRICE.test(last.text.trim()) ? REAL_PRICE.exec(said) : null;
    if (!real) return false;
    last.text = last.text.trim().replace(FULL_PRICE, "") || (real[1] ?? "");
    last.amount = entry.amount;
    return true;
  },
  (last, entry, said) => {
    if (!entry.amount || !saysAny(MY_SHARE, said) || Number(entry.amount) >= Number(last.amount)) return false;
    last.note = `${said} ${entry.amount}，全部 ${last.amount}`;
    last.amount = entry.amount;
    return true;
  },
  // 每個人 450 我先刷卡總共 1800: all of it left the user's account.
  (last, entry, said) => {
    if (!EACH_PERSON.test(last.text.trim()) || !PAID_FOR_ALL.test(said) || Number(entry.amount) <= Number(last.amount)) return false;
    last.note = `每人 ${last.amount}`;
    last.text = `${last.text.trim().replace(EACH_PERSON, "")} ${/刷卡|信用卡/u.exec(said)?.[0] ?? ""}`;
    last.amount = entry.amount;
    return true;
  },
  (last, entry, said) => {
    if (!THEIR_PART.test(said) || Number(entry.amount) >= Number(last.amount)) return false;
    last.note = `${said} ${entry.amount}，全部 ${last.amount}`;
    last.amount = decimalText(Number(last.amount) - Number(entry.amount));
    return true;
  },
  (last, entry, said, isFirst) => {
    if (!isFirst || !TOTAL_OF_SEVERAL.test(said) || Number(entry.amount) % Number(last.amount) !== 0) return false;
    last.amount = entry.amount;
    return true;
  },
];

/** 飲料 50 不是 60 is one drink, and so are 飲料 60 不對是 50 and 停車付 100 找 20. */
function dropCorrections(entries: Entry[]): Entry[] {
  const kept: Entry[] = [];
  for (const entry of entries) {
    const said = entry.text.replace(/[\s,]/gu, "");
    const last = kept[kept.length - 1] as Entry | undefined;
    if (last && /^而?不是$/u.test(said)) continue;
    const saved = entries.length > 1 ? SAVED.exec(said) : null;
    if (saved) {
      if (saved[1]) kept.push({ ...entry, text: saved[1], amount: "" });
    } else if (last && !last.amount) {
      // 外套便宜了 50 花了 200: the thing was named before the money saved.
      kept[kept.length - 1] = { ...entry, text: `${last.text} ${entry.text}` };
    } else if (!last || !CORRECTIONS.some((correct) => correct(last, entry, said, kept.length === 1))) kept.push({ ...entry });
  }
  return kept;
}

// Reads one clause. Most people say the thing first ("咖啡80停車30"); some say
// the price first ("180買牛肉麵"), which shows as a first amount with nothing
// before it.
function clauseEntries(clause: string): Entry[] {
  const amounts = findAmounts(clause);
  if (amounts.length === 0) return hasWords(clause) ? [{ text: clause, amount: "" }] : [];
  if (amounts.length === 1) {
    const [only] = amounts;
    return [{ text: `${clause.slice(0, only.start)} ${clause.slice(only.end)}`, amount: only.value }];
  }
  const amountFirst = !hasWords(clause.slice(0, amounts[0].start));
  let meal: MealSlot | undefined;
  let previous = "";
  return amounts.map((amount, index) => {
    const previousEnd = index === 0 ? 0 : amounts[index - 1].end;
    const nextStart = amounts[index + 1]?.start ?? clause.length;
    const tail = index === amounts.length - 1 ? ` ${clause.slice(amount.end)}` : "";
    const said = amountFirst
      ? clause.slice(amount.end, nextStart)
      : `${clause.slice(previousEnd, amount.start)}${tail}`;
    // 飲料 30 45 is two drinks.
    const text = /^[\s,]*$/u.test(said) ? previous : said;
    previous = text;
    meal = mealIn(text) ?? meal;
    // 咖啡 45 跟御飯糰 35: the 跟 joins two things, unless something is done with somebody.
    return { text: index > 0 ? text.replace(/^\s*(?:跟|和|以及)(?!.{1,8}[吃喝買看唱搭借拿分付出人半])/u, "") : text, amount: amount.value, meal };
  });
}

function dropSpokenTotal(entries: Entry[]): Entry[] {
  const last = entries[entries.length - 1];
  // 台北到台中 700 來回 1400 is one ride there and back.
  if (entries.length === 2 && /^(?:來回|總共|一共|共)+$/u.test(last.text.replace(/[\s,是]/gu, "")) && Number(last.amount) > 0 && Number(last.amount) % Number(entries[0].amount) === 0) return [{ ...entries[0], amount: last.amount }];
  if (entries.length < 3 || !last || !TOTAL_ONLY.test(last.text.replace(/[\s,是]/gu, ""))) return entries;
  const sum = entries.slice(0, -1).reduce((total, entry) => total + Number(entry.amount), 0);
  return Math.abs(sum - Number(last.amount)) < 0.005 ? entries.slice(0, -1) : entries;
}

/** Joins "今天中午，牛肉麵，180" back into one entry before it is interpreted. */
function joinDangling(entries: Entry[]): Entry[] {
  const joined: Entry[] = [];
  let pending = "";
  for (const entry of entries) {
    if (!entry.amount) {
      pending = `${pending} ${entry.text}`;
      continue;
    }
    joined.push({ ...entry, text: `${pending} ${entry.text}` });
    pending = "";
  }
  if (!hasWords(pending)) return joined;
  const last = joined[joined.length - 1];
  if (last) last.text = `${last.text} ${pending}`;
  else joined.push({ text: pending, amount: "" });
  return joined;
}

const CARD_BILL = /(?:信用)?卡(?:費|款|帳單|繳[費款]|繳了?(?=\s*$))/u;
const CARD_PAID = /(?:繳|還款|還)了?\s*(.{0,8}?)(?:信用)?卡(?=\s*(?:$|從|用))/u;

/** What is said before the card in 台新卡費 and 繳台新卡, or null when no bill is paid. */
function billNamed(text: string): string | null {
  const bill = CARD_BILL.exec(text);
  return bill ? text.slice(0, bill.index) : CARD_PAID.exec(text)?.[1] ?? null;
}

/** The card a bill is paid for: the one named, or the only one there is. */
export function billedCard(text: string, accounts: LocalParseContext["accounts"]): { name: string; named: boolean } | null {
  const before = billNamed(text)?.trimEnd().toLocaleLowerCase();
  if (before === undefined) return null;
  // 用玉山卡繳費 pays some fee with the card.
  if (/(?:(?<!信)用|刷).{0,8}卡繳/u.test(text)) return null;
  const cards = accounts.filter(({ name }) => isCreditCard(name));
  const named = cards.find(({ name }) => {
    const bank = plainName(name).replace(/(?:信用)?卡$/u, "").trim().toLocaleLowerCase();
    return bank && before.endsWith(bank);
  });
  if (named) return { name: named.name, named: true };
  return cards.length === 1 && !/[^\s繳付還了個月本這上]$/u.test(before) ? { name: cards[0].name, named: false } : null;
}

const STORED_VALUE = /儲值|加值/u;
const WITHDRAWAL = /提款|領錢|提領|(?:(?:^|[^認])領[了出]?(?:現金)?\s*$)/u;
const PAID_OUT = /發票|獎|薪|津貼|補助|紅包|年金|退休/u;

// 存錢 5000 names no account, and is not spent either.
const JUST_SAVED = /^[\s\uF000-\uF8FF]*我?[去有]?存(?:錢|款|了|起來)*\s*$/u;
const TRANSFER_WORDS = [/存\s*[到進入款]|存(?=\S{0,6}(?:銀行|郵政|郵局|帳戶))/u, /匯(?!率)|轉(?![角運賣蛋])/u, /提款|領錢|提領/u];

type Said = { text: string; amount: string; base: AiSuggestionInput; explicit: string[]; context: LocalParseContext };

/** Money moved between the user's own accounts; `explicit` names what the sentence itself said. */
function moved({ amount, base, explicit }: Said, source: AccountMention | undefined, transferAccount: string, named: boolean): AiSuggestionInput {
  return {
    ...base,
    kind: "transfer",
    account: source?.name ?? "",
    transferAccount,
    amount,
    explicit: ["kind", ...(named ? ["transferAccount"] : []), ...explicit, ...(source ? ["account"] : [])],
  };
}

/** Where money that is put away or put on a card goes to. */
function destinationIn(text: string, mentions: readonly AccountMention[]): AccountMention | undefined {
  // 儲值悠遊卡 and 悠遊卡加值 put money on the card; it is spent on the ride.
  const topped = STORED_VALUE.test(text)
    ? mentions.find((mention) => /(?:儲值|加值)[到進]?\s*$/u.test(text.slice(0, mention.index)) || /^\s*(?:自動)?(?:儲值|加值)/u.test(text.slice(mention.index + mention.length)))
    : undefined;
  return topped ?? mentions.find((mention) => mention.destination) ?? (mentions.length > 1 ? mentions[1] : undefined);
}

function transferInput(said: Said): AiSuggestionInput | null {
  const { text, context: { accounts } } = said;
  const card = billedCard(text, accounts);
  if (card) return moved(said, accountMentions(text, accounts, true).find(({ name }) => name !== card.name && !isCreditCard(name)), card.name, card.named);
  if (WITHDRAWAL.test(text) && !PAID_OUT.test(text)) {
    const cash = accounts.find(({ name }) => /現金|錢包|cash|wallet/iu.test(name));
    return cash ? moved(said, accountMentions(text, accounts, true).find(({ name }) => name !== cash.name), cash.name, false) : null;
  }
  if (!saysAny([STORED_VALUE, JUST_SAVED, ...TRANSFER_WORDS], text)) return null;
  const mentions = accountMentions(text, accounts, true);
  // 薪水存進台銀 is pay that came in there, not a move from another account.
  if (isEarned(text) && mentions.length < 2) return null;
  const destination = destinationIn(text, mentions);
  if (destination) return moved(said, mentions.find((mention) => mention !== destination), destination.name, true);
  // Without a known destination this is a payment to somebody, not a move
  // between the user's own accounts.
  return JUST_SAVED.test(text) ? moved(said, undefined, "", false) : null;
}

// A price in another currency is not that many dollars.
const FOREIGN: ReadonlyArray<[RegExp, string]> = [
  [/美金|美元|\busd\b/iu, "USD"], [/日幣|日圓|日元|\bjpy\b/iu, "JPY"], [/人民幣|\b(?:rmb|cny)\b/iu, "CNY"], [/港幣|港元|\bhkd\b/iu, "HKD"],
  [/韓元|韓幣|韓圜|\bkrw\b/iu, "KRW"], [/歐元|\beur\b/iu, "EUR"], [/英鎊|\bgbp\b/iu, "GBP"], [/泰銖|\bthb\b/iu, "THB"], [/澳幣|\baud\b/iu, "AUD"],
];

/** The other currency a price is said in; 換美金 3000 pays 3000 of the usual one. */
function foreignPrice(text: string): { word: string; currency: string } | null {
  if (/[換買賣]了?(?:美|日|人民|港|韓|歐|英|泰|澳)/u.test(text)) return null;
  for (const [pattern, currency] of FOREIGN) {
    const match = pattern.exec(text);
    if (match) return { word: match[0], currency };
  }
  return null;
}

const PAID_IN = new RegExp(`分${TERMS}(?:零利率|免利率|0利率)?`, "u");

/** The parts of a note, one after another. */
function noted(...parts: ReadonlyArray<unknown>): string {
  return parts.filter(Boolean).join("；");
}

/** The account that pays, and the text without it. */
function paidWith(spoken: string, accounts: LocalParseContext["accounts"]): { account: string; remaining: string } {
  const [found] = accountMentions(spoken, accounts, false) as [AccountMention?];
  const isBill = billNamed(spoken) !== null;
  // 繳台新信用卡費 names whose bill it is, not what paid it.
  if (found && (!isBill || /[用從以]\s*$/u.test(spoken.slice(0, found.index)))) return { account: found.name, remaining: removeAccount(spoken, found) };
  const implied = isBill ? null : impliedAccount(spoken, accounts);
  if (implied) return { account: implied.name, remaining: spoken.replace(implied.phrase, " ") };
  return { account: "", remaining: spoken };
}

/** Whom the money went to or came from, and what for. */
function partyAndItem(remaining: string, isIncome: boolean, shops: readonly string[]): { counterparty: string; itemName: string } {
  const people = betweenPeople(withoutTimes(remaining));
  if (people) return people;
  const description = cleanDescription(withoutTimes(remaining).replace(/收到|進帳|入帳|賺了?|(?:領了?\s*$)/gu, " "));
  const payee = isIncome ? null : /(?:轉帳|轉)?(?:給|轉給)(.{1,8})$/u.exec(cleanDescription(remaining));
  if (!payee) return splitPartyAndItem(description, shops);
  return { counterparty: cleanDescription(payee[1]), itemName: cleanDescription(description.slice(0, Math.max(0, description.length - payee[0].length))) };
}

/** The day, the price, and how often, which are the same for a transfer and a purchase. */
function basicsOf(entry: Entry, heard: string, date: string | null, context: LocalParseContext): { spoken: string; base: AiSuggestionInput; explicit: string[]; abroad: string } {
  const foreign = foreignPrice(heard);
  const abroad = foreign ? context.accounts.find(({ currency }) => currency === foreign.currency) : undefined;
  // What the bank will charge for it is not known yet.
  const isUnpriced = Boolean(foreign && !abroad);
  const spoken = spokenRepeat(foreign ? heard.replace(foreign.word, " ") : heard).rest.replace(/每一?天/u, " ").replace(PAID_IN, " ");
  const { every } = spokenRepeat(heard);
  const note = noted(entry.note, isUnpriced && `${foreign?.word} ${entry.amount}`, PAID_IN.exec(heard)?.[0].trim());
  const explicit = [...(date ? ["date"] : []), ...(entry.amount && !isUnpriced ? ["amount"] : [])];
  const base: AiSuggestionInput = {
    date: date ?? context.today,
    amount: isUnpriced ? "" : entry.amount,
    ...(note ? { note } : {}),
    ...(every ? { repeats: "prompt-next-cycle", ...repeatEveryFields(every) } : {}),
  };
  return { spoken, base, explicit, abroad: abroad?.name ?? "" };
}

function entryInput(entry: Entry, inheritedDate: string | null, dates: readonly string[], context: LocalParseContext, shops: readonly string[], restore: (value: string) => string): { input: AiSuggestionInput; date: string | null } {
  const mark = /[\uF000-\uF8FF]/u.exec(entry.text);
  const date = mark ? dates[mark[0].charCodeAt(0) - FIRST_DATE_MARK] : inheritedDate;
  const { spoken, base, explicit, abroad } = basicsOf(entry, restore(entry.text.replace(/[\uF000-\uF8FF]/gu, " ")), date, context);

  const transfer = transferInput({ text: spoken, amount: entry.amount, base, explicit, context });
  if (transfer) return { input: transfer, date };

  const isIncome = isEarned(spoken) || saysAny([...MONEY_BACK, GIVEN, PAID_ME, SOLD], spoken);
  const paid = paidWith(spoken, context.accounts);
  const account = paid.account || abroad;
  const wallet = account ? null : WALLET_PHRASE.exec(paid.remaining);
  if (wallet) base.note = noted(base.note, wallet[1] ?? wallet[2]);
  const { counterparty, itemName: named } = partyAndItem(wallet ? paid.remaining.replace(wallet[0], " ") : paid.remaining, isIncome, shops);
  const itemName = dropMealPrefix(named);
  // The guess reads the whole phrase, because the time of day and the meal
  // name are gone from the trimmed description.
  // 小美還我午餐錢 is money back, not income from lunch.
  const isMoneyBack = isIncome && !saysAny([...INCOME_WORDS, GIVEN], spoken);
  const { category, stated } = isMoneyBack
    ? { category: pickCategory([spoken.includes("退") ? "退款收入" : "", FALLBACK_INCOME_CATEGORY], context.categories), stated: false }
    : categorize(spoken, isIncome, itemName, counterparty, { ...context, hour: entry.meal ? MEAL_HOURS[entry.meal] : context.hour });
  const known: ReadonlyArray<readonly [string, unknown]> = [["account", account], ["category", stated], ["kind", isIncome], ["counterparty", counterparty], ["itemName", itemName]];
  explicit.push(...known.filter(([, value]) => value).map(([field]) => field));
  return { input: { ...base, kind: isIncome ? "income" : "expense", account, category, counterparty, itemName, explicit }, date };
}

/**
 * The model is not asked about repeats, so what the sentence says about them is
 * read here and given to its entry of the same amount.
 */
export function withSpokenRepeats(inputs: AiSuggestionInput[], spoken: readonly AiSuggestionInput[]): AiSuggestionInput[] {
  const repeating = spoken.filter((entry) => entry.repeats && Number(entry.amount) > 0);
  return inputs.map((input) => {
    const said = repeating.find((entry) => Number(entry.amount) === Number(input.amount || input.transferAmount));
    return said ? { ...input, repeats: said.repeats, ...(said.repeatEvery ? { repeatEvery: said.repeatEvery } : {}) } : input;
  });
}

// foodpanda289 and Uber235 run a name and a price together; B12 and v2 are names.
const GLUED = /((?<![a-z])[a-z]{3,}|\bAA)(\d{2,5})(?![\d.a-z])/giu;

const NOT_EATEN = /(?:早餐|早上|中午|午餐|晚餐|晚上)沒有?吃/gu;

/** 外套 600 折 100 costs 500. */
function lessDiscount(text: string): string {
  return text.replace(/(?<![\d.])(\d{3,6})\s*(?:[元塊]\s*)?(?:折價|折扣|折抵|現折|折|減)\s*(\d{1,5})(?![\d.折%])/gu, (whole, full: string, off: string) =>
    Number(off) < Number(full) ? String(Number(full) - Number(off)) : whole);
}

const WEEK = "(?:週|周|星期|禮拜)";
const WEEK_RANGE = new RegExp(String.raw`((?:上|這|本)個?)?${WEEK}([一二三四五六日天])\s*(?:到|至|~|-)\s*(?:(?:上|這|本)個?)?${WEEK}?([一二三四五六日天])`, "u");
const WHOLE_WEEK = new RegExp(`(上|這|本)個?${WEEK}(?![一二三四五六日天])`, "u");
const LAST_DAYS = new RegExp(`(?:這|最近|過去)(${NUMBER_WORD})天`, "u");
const DAILY = /每一?[天日]|天天|各(?=\s*[\d一二兩三四五六七八九])/gu;
const LONGEST_RANGE = 31;

// `spoken` when both ends were named, not only 這禮拜.
type DayRange = { start: number; end: number; from: string; to: string; spoken?: boolean };

function weekRange(text: string, today: string): DayRange | null {
  const week = WEEK_RANGE.exec(text);
  if (week) {
    const length = (WEEKDAYS[week[3]] - WEEKDAYS[week[2]] + 7) % 7;
    let from = weekdayToIso(today, week[1] ?? "", week[2]);
    // Said in the middle of a week, 週一到週五 is the last one that is over.
    if (!week[1] && shiftDays(from, length) > today) from = shiftDays(from, -7);
    return { start: week.index, end: week.index + week[0].length, from, to: shiftDays(from, length), spoken: true };
  }
  const whole = WHOLE_WEEK.exec(text);
  if (whole) {
    const from = weekdayToIso(today, whole[1], "一");
    return { start: whole.index, end: whole.index + whole[0].length, from, to: shiftDays(from, 6) };
  }
  const last = LAST_DAYS.exec(text);
  return last ? { start: last.index, end: last.index + last[0].length, from: shiftDays(today, 1 - numberWord(last[1])), to: today } : null;
}

function dateRange(text: string, today: string): DayRange | null {
  const first = findDate(text, today);
  const between = first ? /^\s*[到至~-]\s*/u.exec(text.slice(first.end)) : null;
  if (!first || !between) return null;
  const after = first.end + between[0].length;
  const second = findDate(text.slice(after), today);
  return second?.start === 0 && second.date > first.date ? { start: first.start, end: after + second.end, from: first.date, to: second.date, spoken: true } : null;
}

/** 週一到週五午餐每天 100 is a lunch on each of those days, as far as they have come. */
function onDaysOfRange(text: string, today: string): string {
  return text.split(/([,，、。;；\n])/u).map((clause) => {
    const range = weekRange(clause, today) ?? dateRange(clause, today);
    if (!range) return clause;
    const whole = `${clause.slice(0, range.start).replace(/(?:每週|從)\s*$/u, "")}${clause.slice(range.end)}`;
    const rest = whole.replace(DAILY, "");
    // 週一到週五出差住宿 5000 is one price, on the day it began.
    if (rest === whole) return range.spoken ? `${range.from} ${whole}` : clause;
    const days: string[] = [];
    for (let day = range.from; day <= range.to && day <= today && days.length < LONGEST_RANGE; day = shiftDays(day, 1)) days.push(day);
    return days.length > 0 ? days.map((day) => `${day} ${rest}`).join("，") : clause;
  }).join("");
}

/**
 * The day in a repeat, put the way findDate reads one: 每週三 is on Wednesday,
 * 每週一三五 is three entries a week, and 每年五月 stands on the first of May.
 */
function withRepeatDays(text: string): string {
  return text.split(/([,，、。;；\n])/u).map((clause) => {
    const several = /每個?(?:週|周|星期|禮拜)([一二三四五六日天]{2,})(?![百千萬十])/u.exec(clause);
    if (several) {
      const after = clause.slice(several.index + several[0].length);
      return [...several[1]].map((day) => `${clause.slice(0, several.index)}每週 週${day}${after}`).join("，");
    }
    return clause
      .replace(/每個?(?:週|周|星期|禮拜)(?=[一二三四五六日天](?!用品))/u, "每週 週")
      .replace(new RegExp(String.raw`(每(?:個|一)?月)\s*(${NUMBER_WORD})\s*日`, "u"), "$1 $2號")
      .replace(new RegExp(String.raw`(每一?年)\s*(${NUMBER_WORD})月(?!\s*${NUMBER_WORD}\s*(?:日|號))`, "u"), "$1 $2月1日 ");
  }).join("");
}

/** 昨天跟今天午餐各 100 is one lunch on each of two days. */
function onEachDay(text: string): string {
  return text.replace(/([\uF000-\uF8FF])\s*(?:跟|和|與|、|還有)\s*([\uF000-\uF8FF])([^,，、。;；\n]*?)都?各(?=\s*\d|[一二兩三四五六七八九])([^,，、。;；\n]*)/gu, "$1$3$4，$2$3$4");
}

/**
 * Parses a sentence into suggestion inputs. A clause without a price is kept
 * with an empty amount so the caller can ask for it instead of losing it.
 */
export function parseLedgerSentence(sentence: string, context: LocalParseContext): AiSuggestionInput[] {
  const normalized = withOwnAccountNames(asMeant(sentence.normalize("NFKC")).replace(/臺/gu, "台").replace(/(\d),(?=\d{3}(?!\d))/gu, "$1"), context.accounts);
  const historyShops = (context.history ?? []).map((entry) => entry.counterparty).filter((name) => name.length >= 2);
  const shops = [...new Set([...KNOWN_SHOPS, ...historyShops])];
  const names = [
    ...context.accounts.map((account) => account.name),
    ...historyShops,
    ...(context.history ?? []).map((entry) => entry.itemName).filter((name) => name.length >= 2 && !/^\d+$/.test(name)),
  ];

  const { text: safe, restore } = protectNames(withRepeatDays(normalized), names);
  const { text, dates } = markDates(onDaysOfRange(safe, context.today).replace(GLUED, "$1 $2").replace(/\d{1,2}[:：]\d{2}/gu, " "), context.today);
  const entries = onEachDay(lessDiscount(text)).replace(NOT_EATEN, "，").split(CLAUSE_BREAK).flatMap(clauseEntries);
  // 都用現金 at the end is said of everything before it.
  const paidAlike = entries.length > 1 && /(?:都|全部|通通)是?[用刷付從][^,，、。;；]*$/u.test(normalized);
  let inheritedDate: string | null = null;
  const inputs: AiSuggestionInput[] = [];
  for (const entry of dropSpokenTotal(dropCorrections(joinDangling(entries))).map(withQuantity)) {
    const said = restore(entry.text.replace(/[\uF000-\uF8FF]/gu, " ")).trim();
    if (THEY_PAID.test(said)) continue;
    const last = inputs[inputs.length - 1];
    // 他之後要還我 180 has not happened yet, so it is a note and not an entry.
    if (last && NOT_YET.test(said)) {
      last.note = [last.note, `${said.replace(/\s+/gu, " ")} ${entry.amount}`.trim()].filter(Boolean).join("；");
      continue;
    }
    const { input, date } = entryInput(entry, inheritedDate, dates, context, shops, restore);
    // A date holds for everything said after it, until the next one.
    inheritedDate = date;
    inputs.push(input);
  }
  const paidWith = paidAlike ? inputs[inputs.length - 1]?.account : "";
  if (paidWith) return inputs.map((input) => input.account || input.kind === "transfer" ? input : { ...input, account: paidWith, explicit: [...input.explicit as string[], "account"] });
  return inputs;
}

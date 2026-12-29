import { banksIn } from "./banks";
import { accountMentions, categorize, findDate, KNOWN_SHOPS, type LocalParseContext } from "./localParse";
import type { AiSuggestionInput } from "./parse";

// Reads the text message a bank or a payment app sends after a purchase.
//
// Such a text is full of numbers that are not the price (card digits, a clock,
// a balance), so the sentence parser cannot be used on it. The rules here are
// strict on purpose: a text becomes an entry only when it says that money was
// spent, and a one-time code, a refused payment, a bill, a transfer, or an
// advertisement never does. The reading knows nothing about where the text
// came from, so a pasted text and a shared one are treated the same.

export type BankTextReading =
  // An ordinary sentence. The sentence parser takes it from here.
  | { kind: "sentence" }
  // A one-time code. It is not an entry, and the caller should forget the text.
  | { kind: "code" }
  // A notice, but not about a finished purchase.
  | { kind: "no-purchase" }
  // `foreign` holds the price as written when the text has no local price.
  | { kind: "purchase"; inputs: AiSuggestionInput[]; foreign?: string };

const CODE_WORDS = /驗證碼|認證碼|確認碼|校驗碼|安全碼|驗證密碼|動態密碼|交易密碼|簡訊密碼|一次性|OTP|verification code|passcode|security code|one[- ]time/iu;
const NOTICE_WORDS = [
  /末\s*[三四五345]\s*碼|卡號|尾號|貴戶|貴客戶|您的?(?:信用卡|金融卡|簽帳|帳戶|卡片)/u,
  /(?:刷卡|消費|交易|扣款|付款)(?:成功)?通知/u,
  /(?:銀行|信託|信用卡|郵局)[^,。]{0,10}(?:提醒|通知|:)/u,
];
/** 【台新銀行】 is how a bank signs a message. */
function isSigned(text: string): boolean {
  return [...text.matchAll(/【([^【】]*)】/gu)].some(([, sender]) => /銀行|信託|信用卡|郵局|pay/iu.test(sender));
}
// People do not address themselves as 您 or read out a web address.
const NOTICE_TONE = /您|貴戶|https?:/iu;
const NOTICE_TONE_LENGTH = 15;

const CARD_TAIL = new RegExp([
  // 末四碼 1234, 卡號末4碼: 1234 and 尾號 1234.
  String.raw`(?:(?:(?:卡號|帳號|帳戶)\s*)?[末後尾]\s*(?:[三四五345]\s*碼|號)|[卡尾帳]號)\s*(?:[為是:]\s*)?[x*]*(\d{3,5})(?!\d)`,
  // ****1234.
  String.raw`[x*]{2,}(\d{3,5})(?!\d)`,
].join("|"), "iu");
// 下午 1:05, 13:05:20 and 13時5分.
const TIME_OF_DAY = "上午|早上|凌晨|中午|下午|晚上";
const MINUTES = String.raw`:(\d{2})(?::\d{2})?|時\s*\d{1,2}\s*分(?:\s*\d{1,2}\s*秒)?`;
const CLOCK = new RegExp(String.raw`(?:(${TIME_OF_DAY})\s*)?(\d{1,2})(?:${MINUTES})`, "u");
const DATE = new RegExp([
  // 115年12月26日 and 12月26日.
  String.raw`\d{2,4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日`,
  String.raw`\d{1,2}\s*月\s*\d{1,2}\s*日`,
  // 2026/12/26 and 12/26.
  String.raw`(?<!\d)\d{3,4}[/.-]\d{1,2}[/.-]\d{1,2}(?!\d)`,
  String.raw`(?<![\d/])\d{1,2}\/\d{1,2}(?![\d/])`,
].join("|"), "gu");

const CURRENCIES: Record<string, string> = {
  us$: "USD", usd: "USD", 美元: "USD", 美金: "USD", jpy: "JPY", 日圓: "JPY", 日元: "JPY", 日幣: "JPY",
  eur: "EUR", 歐元: "EUR", krw: "KRW", 韓元: "KRW", 韓幣: "KRW", hkd: "HKD", hk$: "HKD", 港幣: "HKD",
  cny: "CNY", rmb: "CNY", 人民幣: "CNY", gbp: "GBP", 英鎊: "GBP", sgd: "SGD", thb: "THB", 泰銖: "THB", aud: "AUD",
};
const FOREIGN = Object.keys(CURRENCIES).map((name) => name.replace("$", String.raw`\$`)).join("|");
const NUMBER = String.raw`(\d+(?:\.\d{1,2})?)(?![\d.])`;
const MONEY = new RegExp([
  String.raw`(${FOREIGN})\s*:?\s*${NUMBER}`,
  String.raw`${NUMBER}\s*(${FOREIGN})`,
  String.raw`(?:nt\$?|ntd|twd|新?台幣|\$)\s*:?\s*${NUMBER}\s*[元圓]?`,
  String.raw`${NUMBER}\s*[元圓]`,
  String.raw`金額\s*[為是:]?\s*${NUMBER}`,
].join("|"), "giu");
// A balance, a limit, a reward, or a fee is money too, but not the price.
const NOT_THE_PRICE = /(?:餘額|額度|剩餘|可用|累計|累積|滿|達|回饋|手續費|年費|點數|紅利|折抵|每期|應繳)[^,。;\n]{0,8}$/u;

const SPENT = "消費|刷卡|簽帳|感應|付款|支付|購物";
// These also describe money moving without a purchase, so they need a shop.
const MOVED = "扣款|扣繳|交易|支出";
const SPENT_WORDS = new RegExp(SPENT, "u");
const MOVED_WORDS = new RegExp(MOVED, "u");

// Anywhere in the text, these mean the purchase did not stand.
const UNDONE = /失敗|未成功|不成功|未完成|未通過|遭拒|被拒|拒絕|已取消|取消交易|交易取消|沖正|沖銷|退貨|退款|退刷|刷退/u;
// Up to the price, these mean the money is not a purchase, or not spent yet.
const OTHER_MATTER = [
  /存入|入帳|轉入|轉出|轉帳|匯款|匯入|提款|提領|預借/u,
  /繳款|應繳|帳單|卡費|卡款|薪|包裹|取貨|到貨/u,
  /即將|將於|預計|消費達|每筆|單筆|滿\s*(?:(?:nt\$?|\$)\s*)?\d/iu,
  /[請待未][^,。]{0,12}(?:付款|支付|繳)/u,
];
const ADVERTISEMENT = /即日起|活動期間|首刷|抽獎|登錄|優惠|折扣|回饋|限時|加碼|[享打]\s*\d+\s*折/u;

function normalize(text: string): string {
  return text.normalize("NFKC").replace(/臺/gu, "台").replace(/(\d),(?=\d{3}(?!\d))/gu, "$1");
}

/** 115/12/26 is a year of the Republic; the other forms are read as spoken ones are. */
function dateIn(text: string, today: string): string | null {
  const western = text
    .replace(/(?<!\d)(1\d{2})(?=\s*年|[/.-]\d{1,2}[/.-]\d{1,2}(?!\d))/gu, (year) => String(Number(year) + 1911))
    .replace(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/gu, "$1/$2/$3 ");
  const first = new RegExp(DATE.source, "u").exec(western);
  return first ? findDate(first[0], today)?.date ?? null : null;
}

function hourIn(text: string): number | undefined {
  const clock = CLOCK.exec(text);
  if (!clock) return undefined;
  const hour = Number(clock[2]);
  if (hour > 23) return undefined;
  return /下午|晚上/u.test(clock[1] ?? "") && hour < 12 ? hour + 12 : hour;
}

type Price = { value: string; currency: string; start: number; end: number };

function pricesIn(text: string): Price[] {
  return [...text.matchAll(MONEY)].flatMap((match) => {
    if (NOT_THE_PRICE.test(text.slice(0, match.index))) return [];
    const value = match[2] ?? match[3] ?? match[5] ?? match[6] ?? match[7];
    if (Number(value) <= 0) return [];
    const named = match[1] ?? match[4];
    return [{
      value: Number(value).toString(),
      currency: named ? CURRENCIES[named.toLocaleLowerCase()] : "TWD",
      start: match.index,
      end: match.index + match[0].length,
    }];
  });
}

const NOT_A_SHOP = [
  /^(?:消費|刷卡|簽帳|感應|付款|支付|購物|扣款|交易)/u,
  /信用卡|金融卡|卡片|卡號|末.碼|尾號|帳戶|帳號|本行|您/u,
  /^(?:國內|國外|海外|網路|線上|實體|商店|店家|特店)$/u,
  /^[\d\s.]*$/u,
];

type Shops = { used: readonly string[]; common: readonly string[] };

/** The shop of a longer name, such as 全聯 in 全聯福利中心-板橋店. */
export function knownShop(name: string, shops: readonly string[]): string | undefined {
  return [...shops].sort((a, b) => b.length - a.length).find((shop) => name.toLocaleLowerCase().startsWith(shop.toLocaleLowerCase()));
}

function shopName(raw: string, shops: Shops): string {
  const name = raw
    .replace(new RegExp(MONEY.source, "giu"), "\n").split("\n")[0]
    .replace(/(?:使用|透過|[以用刷](?=[^,]*(?:卡|pay|支付))).*$/iu, "")
    .replace(/^[\s:「『"']*[於在]?\s*/u, "")
    .replace(/(?:有一筆|一筆|一般|網路|線上|進行|完成|成功|的|[\s」』"'.:-])+$/u, "")
    .trim();
  if (!name || name.length > 40 || NOT_A_SHOP.some((words) => words.test(name))) return "";
  // 全聯福利中心-板橋店 is the 全聯 the ledger already knows.
  return knownShop(name, shops.used) ?? knownShop(name, shops.common) ?? name;
}

function shopIn(text: string, price: Price, shops: Shops): string {
  const labelled = /(?:特約商店|商店名稱|交易商店|消費商店|商店|店家|商家|特店|消費地點|消費店家)(?:名稱)?\s*[:為是]\s*([^,。;()\n]{1,40})/u.exec(text);
  const found = labelled ? shopName(labelled[1], shops) : "";
  if (found) return found;
  for (const match of text.matchAll(new RegExp(String.raw`(?:於|在|@)\s*([^,。;()\n於在]{1,40}?)\s*(?=${SPENT}|${MOVED}|[,。;()\n]|$)`, "gu"))) {
    const shop = shopName(match[1], shops);
    if (shop) return shop;
  }
  const bracket = /^\s*\(([^)]{1,40})\)/u.exec(text.slice(price.end));
  return bracket && !/約|含|分期|另計/u.test(bracket[1]) ? shopName(bracket[1], shops) : "";
}

/** The account the text is about, only when nothing else fits as well. */
function accountIn(text: string, accounts: LocalParseContext["accounts"]): string {
  const only = (names: string[]) => names.length === 1 ? names[0] : "";
  const names = accounts.map((account) => account.name);
  const tail = CARD_TAIL.exec(text);
  const digits = tail?.[1] ?? tail?.[2];
  const byDigits = digits ? only(names.filter((name) => name.includes(digits))) : "";
  if (byDigits) return byDigits;
  const [mention] = accountMentions(text, accounts, false);
  if (mention && !/^(?:信用卡|金融卡|帳戶|銀行|現金)$/u.test(mention.name)) return mention.name;

  const banks = banksIn(text);
  const isCard = /信用卡|刷卡|簽帳/u.test(text);
  if (banks.size > 0) {
    const sameBank = names.filter((name) => [...banksIn(normalize(name))].some((bank) => banks.has(bank)));
    if (sameBank.length > 0) return only(sameBank) || (isCard ? only(sameBank.filter((name) => /卡/u.test(name))) : "");
  }
  // Without the bank's name on any account, 信用卡 can still be the one card.
  return isCard ? only(names.filter((name) => /卡|card/iu.test(name) && !/悠遊|一卡通|金融|icash/iu.test(name) && banksIn(normalize(name)).size === 0)) : "";
}

/**
 * The text up to its price says whether the money was spent on something. A
 * closing line about rewards is common on a real notice, which then also names
 * the card or the minute. An advertisement has neither.
 */
function isAboutSomethingElse(text: string, bare: string, price: Price): boolean {
  const clauseEnd = bare.slice(price.end).search(/[,。;!\n]/u);
  const upToPrice = clauseEnd === -1 ? bare : bare.slice(0, price.end + clauseEnd);
  if (OTHER_MATTER.some((words) => words.test(upToPrice)) || ADVERTISEMENT.test(upToPrice)) return true;
  return ADVERTISEMENT.test(bare) && !CARD_TAIL.test(text) && !CLOCK.test(text);
}

function readPurchase(text: string, context: LocalParseContext): { input: AiSuggestionInput; foreign?: string } | null {
  if (UNDONE.test(text)) return null;
  // Dates, clocks, and card digits go first, so what is left to count is money.
  const bare = text
    .replace(DATE, " ")
    .replace(new RegExp(CLOCK.source, "gu"), " ")
    .replace(new RegExp(CARD_TAIL.source, "giu"), " ");
  const prices = pricesIn(bare);
  const price = prices.find(({ currency }) => currency === "TWD") ?? prices[0];
  if (!price || isAboutSomethingElse(text, bare, price)) return null;

  const used = (context.history ?? []).map((entry) => entry.counterparty).filter((name) => name.length >= 2);
  const counterparty = shopIn(bare, price, { used, common: KNOWN_SHOPS });
  if (!SPENT_WORDS.test(bare) && !(counterparty && MOVED_WORDS.test(bare))) return null;

  const date = dateIn(text, context.today);
  const account = accountIn(text, context.accounts);
  const { category } = categorize(counterparty, false, "", counterparty, { ...context, hour: hourIn(text) ?? context.hour });
  const foreign = price.currency === "TWD" ? "" : `${price.currency} ${price.value}`;
  // What the bank will charge is not known yet, so the amount is asked for.
  const said = { date: date ?? "", amount: foreign ? "" : price.value, account, counterparty };
  return {
    input: {
      ...said,
      kind: "expense",
      date: date ?? context.today,
      category,
      itemName: "",
      fromMessage: true,
      ...(foreign ? { note: foreign } : {}),
      explicit: Object.entries(said).filter(([, value]) => value).map(([field]) => field),
    },
    ...(foreign ? { foreign } : {}),
  };
}

export function isOneTimeCode(raw: string): boolean {
  return CODE_WORDS.test(raw) && /\d{4,8}/u.test(raw.normalize("NFKC"));
}

export function readBankText(raw: string, context: LocalParseContext): BankTextReading {
  const text = normalize(raw).trim();
  if (isOneTimeCode(text)) return { kind: "code" };
  const isNotice = isSigned(text) || NOTICE_WORDS.some((words) => words.test(text)) || (NOTICE_TONE.test(text) && text.length >= NOTICE_TONE_LENGTH);
  if (!isNotice) return { kind: "sentence" };

  // Several texts pasted at once stand on lines of their own; one text can
  // also run over several lines, and is then read whole.
  const lines = text.split(/\n+/u).flatMap((line) => readPurchase(line, context) ?? []);
  const purchases = lines.length > 1 ? lines : [readPurchase(text.replace(/\n+/gu, ","), context) ?? []].flat();
  if (purchases.length === 0) return { kind: "no-purchase" };
  const foreign = purchases.find((purchase) => purchase.foreign)?.foreign;
  return { kind: "purchase", inputs: purchases.map(({ input }) => input), ...(foreign ? { foreign } : {}) };
}

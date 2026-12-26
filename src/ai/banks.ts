export const BANKS = [
  "玉山", "國泰", "中信", "中國信託", "台新", "Richart", "RICHART", "富邦", "永豐", "第一銀行", "一銀", "華南", "兆豐", "合庫", "合作金庫", "聯邦", "元大", "星展",
  "匯豐", "渣打", "遠東", "遠銀", "新光", "上海", "凱基", "樂天", "將來", "王道", "郵局", "中華郵政", "彰化", "彰銀", "台灣銀行", "台銀", "土地銀行", "土銀", "台企銀",
];
const SAME_BANK: Record<string, string> = {
  Richart: "台新", RICHART: "台新", 中國信託: "中信", 合作金庫: "合庫", 第一銀行: "一銀", 中華郵政: "郵局", 彰化: "彰銀", 台灣銀行: "台銀", 土地銀行: "土銀", 遠東: "遠銀",
};

export function banksIn(text: string): Set<string> {
  return new Set(BANKS.filter((bank) => text.includes(bank)).map((bank) => SAME_BANK[bank] ?? bank));
}

/** 臺灣銀行 and 台灣銀行 are one name. */
export function plainName(name: string): string {
  return name.normalize("NFKC").replace(/臺/gu, "台");
}

export function isCreditCard(name: string): boolean {
  return /信用卡|visa|master|jcb|(?:(?<!悠遊|金融|簽帳)卡$)/iu.test(name);
}

type Named = Readonly<{ name: string }>;

/** The accounts a bank's word may mean: its cards, or what is not a card. */
function ofBank<T extends Named>(bank: string, accounts: readonly T[], card: boolean): T[] {
  return accounts.filter(({ name }) => isCreditCard(name) === card && banksIn(plainName(name)).has(bank));
}

const sole = <T>(items: readonly T[]): T | undefined => items.length === 1 ? items[0] : undefined;

/** The account somebody means by a name: 台銀 is 臺灣銀行 when that is the only account there. */
export function accountNamed<T extends Named>(said: string, accounts: readonly T[]): T | null {
  const wanted = plainName(said).trim().toLocaleLowerCase();
  if (!wanted) return null;
  const same = accounts.find(({ name }) => name.toLocaleLowerCase() === said.trim().toLocaleLowerCase())
    ?? accounts.find(({ name }) => plainName(name).toLocaleLowerCase() === wanted);
  if (same) return same;
  const bank = sole([...banksIn(plainName(said))]);
  // 台新大樓 is a place and no account: only the bank's own words may stand there.
  if (!bank || !new RegExp(`^(?:${BANK_WORD})(?:銀行|世華|商銀)?(?:${SUFFIX})?$`, "u").test(plainName(said).trim())) return null;
  return sole(ofBank(bank, accounts, /(?<!金融|簽帳)卡$/u.test(said.trim()))) ?? null;
}

const BANK_WORD = [...BANKS].sort((a, b) => b.length - a.length).join("|");
const SUFFIX = "金融卡|簽帳金融卡|簽帳卡|信用卡|卡(?!費|款|帳單|繳|片|號)|帳戶";
const SAID = new RegExp(`(${BANK_WORD})(?:銀行|世華|商銀)?(${SUFFIX})?`, "gu");
const AT_THE_COUNTER = /寄|包裹|郵票|掛號|明信片|郵資/u;
const FROM_OR_TO = /(?:用|從|刷|以|拿|到|進|入|存|轉|匯|繳|還)\s*$/u;
const MOVES_MONEY = /^\s*(?:提|領|扣|轉|匯|存|付|刷|利息|入帳)/u;

function inClause(clause: string, accounts: readonly Named[]): string {
  const own = accounts.map(({ name }) => plainName(name));
  return clause.replace(SAID, (whole: string, word: string, suffix: string | undefined, index: number) => {
    // An account called just that is found by its own name.
    if (own.some((name) => name.length >= whole.length && clause.includes(name) && name.includes(whole))) return whole;
    const before = clause.slice(0, index);
    const after = clause.slice(index + whole.length);
    const bank = SAME_BANK[word] ?? word;
    if (bank === "郵局") {
      const atTheEnd = after.trim() === "" && /入帳|薪|存|提|領|轉|扣|匯/u.test(before);
      if (AT_THE_COUNTER.test(clause) || !(suffix || FROM_OR_TO.test(before) || MOVES_MONEY.test(after) || atTheEnd)) return whole;
    }
    const cards = ofBank(bank, accounts, true);
    const others = ofBank(bank, accounts, false);
    // 台新卡費 is the bill of the card.
    if (/^\s*卡(?:費|款|帳單|繳)/u.test(after)) return sole(cards) ? plainName(cards[0].name).replace(/(?:信用)?卡$/u, "") : whole;
    const byCard = suffix === "信用卡" || suffix === "卡" || /(?:刷|繳|還)\s*$/u.test(before) || /^\s*刷/u.test(after);
    // 晚餐 287 台新 is paid with the card when nothing else is kept at that bank.
    const pays = !suffix && others.length === 0 && (/(?:用|以|拿)\s*$/u.test(before) || (after.trim() === "" && /(?:[\d元塊]|[十百千萬][一二三四五六七八九]?)\s*$/u.test(before)));
    const meant = (byCard || pays ? sole(cards) : undefined) ?? (suffix === "信用卡" ? undefined : sole(others));
    return meant ? plainName(meant.name) : whole;
  });
}

/** Puts the user's own account names where a sentence says a bank's name in another way. */
export function withOwnAccountNames(sentence: string, accounts: readonly Named[]): string {
  return sentence.split(/([,，、。;；\n])/u).map((clause) => inClause(clause, accounts)).join("");
}

// What speech recognition writes for names it does not know.
const MISHEARD: ReadonlyArray<[RegExp, string]> = [
  [/(?:50|五十)[蘭藍欄]/gu, "50嵐"], [/全連(?![鎖接續線])|權聯/gu, "全聯"], [/悠游卡|優遊卡|悠油卡/gu, "悠遊卡"], [/(?:line|賴)\s*配|賴\s*pay/giu, "LINE Pay"],
  [/接口支付/gu, "街口支付"], [/路易沙/gu, "路易莎"], [/好事多/gu, "好市多"], [/康世美/gu, "康是美"], [/寶亞/gu, "寶雅"], [/家樂服/gu, "家樂福"],
];

export function asMeant(sentence: string): string {
  return MISHEARD.reduce((text, [heard, meant]) => text.replace(heard, meant), sentence);
}

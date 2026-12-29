import { describe, expect, test } from "vitest";
import { chineseNumber, parseLedgerSentence, withSpokenRepeats, type LocalParseContext } from "./localParse";

const context: LocalParseContext = {
  accounts: [{ name: "現金" }, { name: "玉山信用卡" }, { name: "郵局" }],
  categories: ["日用", "電子", "交通", "早餐", "午餐", "晚餐", "飲料", "居家", "服飾", "學習", "醫藥", "娛樂", "禮物", "其他", "薪資", "獎勵", "其他收入"],
  today: "2026-12-26",
  hour: 12,
};

function read(sentence: string, overrides: Partial<LocalParseContext> = {}): string[] {
  return parseLedgerSentence(sentence, { ...context, ...overrides })
    .map((item) => [item.itemName || item.counterparty, item.amount, item.category].filter(Boolean).join(" "));
}

function first(sentence: string, overrides: Partial<LocalParseContext> = {}) {
  return parseLedgerSentence(sentence, { ...context, ...overrides })[0];
}

describe("chineseNumber", () => {
  test.each([
    ["兩百五", 250], ["兩百五十", 250], ["一百零五", 105], ["一千二", 1200], ["三萬五", 35000],
    ["五萬二千", 52000], ["三千六百五", 3650], ["十五", 15], ["五十", 50], ["八", 8],
  ])("reads %s as %d", (spoken, value) => {
    expect(chineseNumber(spoken)).toBe(value);
  });

  test("rejects words that are not a number", () => {
    expect(chineseNumber("百香")).toBeNull();
    expect(chineseNumber("")).toBeNull();
  });
});

describe("splitting a sentence into entries", () => {
  test.each([
    ["午餐牛肉麵 180 咖啡 80", ["牛肉麵 180 午餐", "咖啡 80 飲料"]],
    // Speech recognition returns no spaces between items.
    ["晚餐150咖啡80停車費30", ["晚餐 150 晚餐", "咖啡 80 飲料", "停車費 30 交通"]],
    ["早餐80點心50", ["早餐 80 早餐", "點心 50 早餐"]],
    ["停車30日用品200", ["停車 30 交通", "日用品 200 日用"]],
    ["今天中午，牛肉麵，180", ["牛肉麵 180 午餐"]],
    ["180買牛肉麵", ["牛肉麵 180 午餐"]],
    ["牛肉麵180咖啡80總共260", ["牛肉麵 180 午餐", "咖啡 80 飲料"]],
    ["計程車一百二，手機三萬五", ["計程車 120 交通", "手機 35000 電子"]],
    ["花了 1,200 買衣服", ["衣服 1200 服飾"]],
  ])("%s", (sentence, expected) => {
    expect(read(sentence)).toEqual(expected);
  });

  test("keeps an entry with no price so it can be asked for", () => {
    expect(first("牛肉麵")).toMatchObject({ itemName: "牛肉麵", amount: "" });
  });
});

describe("numbers that are not prices", () => {
  test.each([
    ["五十嵐珍珠奶茶 60", "60", "珍珠奶茶"],
    ["7-11 咖啡 45", "45", "咖啡"],
    ["兩杯咖啡 160", "160", "兩杯咖啡"],
    ["牛奶 936ml 90", "90", "牛奶 936ml"],
    ["三明治四十五塊", "45", "三明治"],
    ["iPhone 15 手機殼 390", "390", "iPhone 15 手機殼"],
    ["12:30 午餐便當 100", "100", "便當"],
  ])("%s", (sentence, amount, itemName) => {
    expect(parseLedgerSentence(sentence, context)).toHaveLength(1);
    expect(first(sentence)).toMatchObject({ amount, itemName });
  });
});

describe("dates", () => {
  test.each([
    ["昨天的晚餐200元", "2026-12-25"],
    ["前天看電影 320", "2026-12-24"],
    ["上週五看電影 320", "2026-12-18"],
    ["十二月二十號買書 450", "2026-12-20"],
    ["25號繳電話費 499", "2026-12-25"],
    ["30號繳電話費 499", "2026-11-30"],
    ["咖啡 80", "2026-12-26"],
  ])("%s", (sentence, date) => {
    expect(first(sentence).date).toBe(date);
  });

  test("a month and day far ahead belong to last year", () => {
    expect(first("12/31 紅包 2000", { today: "2027-01-02" }).date).toBe("2026-12-31");
  });

  test("a date holds until the next one", () => {
    expect(parseLedgerSentence("昨天早餐 60 午餐 120，今天咖啡 80", context).map((item) => item.date))
      .toEqual(["2026-12-25", "2026-12-25", "2026-12-26"]);
  });

  test("only a stated date counts as stated", () => {
    expect(first("昨天咖啡 80").explicit).toContain("date");
    expect(first("咖啡 80").explicit).not.toContain("date");
  });
});

describe("accounts, shops, and people", () => {
  test("reads the shop, the item, and how it was paid", () => {
    expect(first("在全聯買香蕉 50 用玉山信用卡")).toMatchObject({ counterparty: "全聯", itemName: "香蕉", account: "玉山信用卡", amount: "50" });
  });

  test("刷卡 and 付現 pick the matching account", () => {
    expect(first("昨晚唱歌刷卡八百")).toMatchObject({ account: "玉山信用卡", itemName: "唱歌", amount: "800" });
    expect(first("加油 1000 用現金付")).toMatchObject({ account: "現金", itemName: "加油" });
  });

  test("leaves the account blank when nobody said one", () => {
    expect(first("午餐 150").account).toBe("");
  });

  test("names the companion of a meal", () => {
    expect(first("7/25 中午和同事吃牛肉麵 480")).toMatchObject({ counterparty: "同事", itemName: "牛肉麵", category: "午餐" });
  });
});

describe("income and transfers", () => {
  test("income words make it income", () => {
    expect(first("收到薪水五萬二")).toMatchObject({ kind: "income", category: "薪資", amount: "52000" });
    expect(first("發票中獎 200")).toMatchObject({ kind: "income", category: "獎勵" });
  });

  test("moves between known accounts are transfers", () => {
    expect(first("從郵局轉 3000 到現金")).toMatchObject({ kind: "transfer", account: "郵局", transferAccount: "現金", amount: "3000" });
    expect(first("提款三千")).toMatchObject({ kind: "transfer", transferAccount: "現金", amount: "3000" });
  });

  test("paying a person is an expense, not a transfer", () => {
    expect(first("轉給小明 500")).toMatchObject({ kind: "expense", counterparty: "小明", amount: "500" });
  });
});

describe("categories", () => {
  test("uses the time of day for a meal nobody named", () => {
    expect(first("牛肉麵 180", { hour: 8 }).category).toBe("早餐");
    expect(first("牛肉麵 180", { hour: 19 }).category).toBe("晚餐");
    expect(first("晚上吃牛肉麵 180", { hour: 8 }).category).toBe("晚餐");
  });

  test("remembers what the user chose last time", () => {
    const history = [{ itemName: "滷肉飯", counterparty: "阿姨", category: "早餐" }];
    expect(first("滷肉飯 45", { hour: 19, history }).category).toBe("早餐");
    expect(first("阿姨 90", { history })).toMatchObject({ category: "早餐", counterparty: "阿姨" });
  });

  test("falls back to 其他 and marks the guess", () => {
    const entry = first("神秘東西 50");
    expect(entry.category).toBe("其他");
    expect(entry.explicit).not.toContain("category");
  });

  test("a category the user says out loud is stated", () => {
    expect(first("午餐 150").explicit).toContain("category");
  });
});

describe("every month", () => {
  test("says when, and stays out of the name", () => {
    expect(first("每個月5號房租 12000")).toMatchObject({ itemName: "房租", amount: "12000", date: "2026-12-05", repeats: "prompt-next-cycle" });
    expect(first("每月都要繳手機費 499")).toMatchObject({ amount: "499", repeats: "prompt-next-cycle" });
  });

  test("belongs to its own entry only", () => {
    const entries = parseLedgerSentence("每個月 Netflix 390，午餐 120", context);
    expect(entries.map((entry) => [entry.amount, entry.repeats])).toEqual([["390", "prompt-next-cycle"], ["120", undefined]]);
    expect(first("這個月水費 300").repeats).toBeUndefined();
  });

  test("is added to what the model answered, by amount", () => {
    const spoken = parseLedgerSentence("每個月 Netflix 390，午餐 120", context);
    expect(withSpokenRepeats([{ amount: 390 }, { amount: "120" }], spoken).map((entry) => entry.repeats)).toEqual(["prompt-next-cycle", undefined]);
  });
});

describe("everyday sentences that used to be read wrong", () => {
  const kinds = (sentence: string) => parseLedgerSentence(sentence, { ...context, accounts: [...context.accounts, { name: "悠遊卡" }, { name: "台新" }] })
    .map(({ kind, account, transferAccount, counterparty, itemName, amount }) => [kind, account, transferAccount, counterparty, itemName, amount].filter(Boolean).join(" "));

  test.each([
    ["小明還我300", "income 小明 還錢 300"],
    ["還小明500", "expense 小明 還錢 500"],
    ["借小美一千", "expense 小美 借出 1000"],
    ["跟媽媽借五千", "income 媽媽 借入 5000"],
    ["媽媽借我五千", "income 媽媽 借入 5000"],
    ["蝦皮退款320", "income 蝦皮 退款 320"],
    ["退貨運費60", "expense 退貨運費 60"],
    ["還房貸20000", "expense 還房貸 20000"],
    ["收到小明還的300", "income 小明 還錢 300"],
    ["小明還了300", "income 小明 還錢 300"],
    ["老闆退我50", "income 老闆退 50"],
    ["退款給客人500", "expense 客人 退款 500"],
    ["奶奶給我紅包2000", "income 奶奶 紅包 2000"],
    ["紅包3600給姪子", "expense 姪子 紅包 3600"],
    ["給小孩零用錢500", "expense 小孩 零用錢 500"],
    ["賣掉舊手機4500", "income 賣掉舊手機 4500"],
    ["朋友還錢500", "income 朋友 還錢 500"],
    ["還錢給小明500", "expense 小明 還錢 500"],
    ["大賣場買菜1250", "expense 大賣場買菜 1250"],
  ])("knows which way the money went: %s", (sentence, expected) => {
    expect(kinds(sentence)).toEqual([expected]);
  });

  test.each([
    ["儲值悠遊卡五百", "transfer 悠遊卡 500"],
    ["悠遊卡加值500", "transfer 悠遊卡 500"],
    ["從台新領3000", "transfer 台新 現金 3000"],
    ["ATM領5000", "transfer 現金 5000"],
    ["繳信用卡費12000", "transfer 玉山信用卡 12000"],
    ["用台新繳玉山信用卡費8000", "transfer 台新 玉山信用卡 8000"],
    ["台新領薪水45000", "income 台新 領薪水 45000"],
    ["刷台新卡買鞋子2480", "expense 台新 鞋子 2480"],
    ["玉山信用卡繳費5200從台新扣", "transfer 台新 玉山信用卡 5200"],
    ["悠遊卡自動加值500", "transfer 悠遊卡 500"],
    ["存500到郵局", "transfer 郵局 500"],
    ["台新轉郵局5000", "transfer 台新 郵局 5000"],
    ["轉帳給房東15000", "expense 房東 15000"],
    ["買悠遊卡100", "expense 悠遊卡 100"],
    ["刷卡買外套2000", "expense 玉山信用卡 外套 2000"],
  ])("moves money between the user's own accounts without spending it: %s", (sentence, expected) => {
    expect(kinds(sentence)).toEqual([expected]);
  });

  test.each([
    ["買兩杯咖啡一杯60", ["兩杯咖啡 120 飲料"]],
    ["三個便當各80", ["三個便當 240 午餐"]],
    ["牛肉麵 35*2", ["牛肉麵 70 午餐"]],
    ["晚餐1百2", ["晚餐 120 晚餐"]],
    ["3千五房租", ["房租 3500 居家"]],
    ["買菜花了三百二十五塊五毛", ["買菜 325.5 日用"]],
    ["爆米花150", ["爆米花 150 其他"]],
    ["午餐花100", ["午餐 100 午餐"]],
    ["電影票兩張各320", ["電影票兩張 640 娛樂"]],
    ["停車100元找零20", ["停車 80 交通"]],
    ["衣服原價1000特價790", ["衣服 790 服飾"]],
    ["花了300買菜", ["買菜 300 日用"]],
    ["大概花了三百塊吃飯", ["吃飯 300 午餐"]],
    ["早上買菜五百多", ["買菜 500 日用"]],
    ["午餐便當一百塊有找", ["便當 100 午餐"]],
    ["買多肉植物150", ["多肉植物 150 其他"]],
    ["晚餐四個人共2400我付我的600", ["晚餐 600 晚餐"]],
    ["這個月網路費699", ["網路費 699 居家"]],
    ["一瓶牛奶89買兩瓶", ["兩瓶牛奶 178 飲料"]],
    ["五個人唱歌2500我出一半", ["五個人唱歌 1250 娛樂"]],
    ["跟小美吃晚餐680一人340", ["晚餐 340 晚餐"]],
    ["下午茶120", ["下午茶 120 午餐"]],
    ["午餐100+20", ["午餐 120 午餐"]],
    ["飲料 30 45", ["飲料 30 飲料", "飲料 45 飲料"]],
    ["加油95無鉛1200", ["加油95無鉛 1200 交通"]],
    ["火鍋1500三個人分我出500", ["火鍋 500 午餐"]],
    ["早上七點半買早餐65", ["早餐 65 早餐"]],
    ["買三送一衛生紙299", ["買三送一衛生紙 299 日用"]],
  ])("reads the price: %s", (sentence, expected) => {
    expect(read(sentence)).toEqual(expected);
  });

  test.each(["飲料50不是60", "飲料60不對是50", "飲料60，不對，是50"])("takes a slip of the tongue back: %s", (sentence) => {
    expect(read(sentence)).toEqual(["飲料 50 飲料"]);
  });

  test("reads the day of the month that was named", () => {
    expect(first("上個月20號房租15000")).toMatchObject({ date: "2026-11-20", itemName: "房租" });
    expect(first("上個月28號房租15000")).toMatchObject({ date: "2026-11-28" });
    expect(first("20號房租15000")).toMatchObject({ date: "2026-12-20" });
    expect(first("這個月5號房租15000")).toMatchObject({ date: "2026-12-05" });
    expect(first("昨天忘記記的午餐110")).toMatchObject({ date: "2026-12-25", itemName: "午餐", amount: "110" });
  });

  test("puts one way of paying on everything it was said of", () => {
    expect(parseLedgerSentence("牛肉麵180小菜50湯30都用現金", context).map(({ account, itemName }) => [account, itemName])).toEqual([["現金", "牛肉麵"], ["現金", "小菜"], ["現金", "湯"]]);
    expect(parseLedgerSentence("牛肉麵180小菜50用現金", context)[0].account).toBe("");
  });

  test("keeps a way to pay that is no account out of what was bought", () => {
    expect(first("用LINE Pay買飲料65")).toMatchObject({ itemName: "飲料", account: "", note: "LINE Pay" });
    expect(first("晚餐320 Apple Pay付的")).toMatchObject({ itemName: "晚餐", note: "Apple Pay" });
    expect(first("藥局買口罩99")).toMatchObject({ counterparty: "藥局", itemName: "口罩" });
    expect(first("小孩零用錢500")).toMatchObject({ kind: "expense", amount: "500" });
  });

  test("does not take the number of a battery for a day", () => {
    expect(first("買2號電池99")).toMatchObject({ date: "2026-12-26", itemName: "2號電池", amount: "99" });
    expect(first("5號房租12000")).toMatchObject({ date: "2026-12-05", itemName: "房租" });
  });

  test("keeps money still to come back as a note on what was paid", () => {
    const entries = parseLedgerSentence("中午跟阿明吃牛肉麵我付了360他之後要還我180", context);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ amount: "360", counterparty: "阿明", itemName: "牛肉麵", note: "他之後要還我 180" });
  });

  test("reads names, terms and discounts as what they are", () => {
    expect(read("我買了一杯50嵐珍奶65")).toHaveLength(1);
    expect(first("50嵐65")).toMatchObject({ counterparty: "50嵐", amount: "65" });
    expect(first("手機30000分12期")).toMatchObject({ itemName: "手機", amount: "30000", note: "分12期" });
    expect(first("外套600折100")).toMatchObject({ itemName: "外套", amount: "500" });
    expect(first("外套8折480")).toMatchObject({ amount: "480" });
    expect(first("外套便宜了50花了200")).toMatchObject({ itemName: "外套", amount: "200" });
    expect(first("原價600特價480的外套")).toMatchObject({ itemName: "外套", amount: "480" });
    expect(read("停車費60一小時共120")).toHaveLength(1);
    expect(first("停車費60一小時共120")).toMatchObject({ amount: "120" });
  });

  test("records one entry for each day of a range", () => {
    // context.today is used as the last day that can have been paid for.
    const at = (sentence: string, today: string) => parseLedgerSentence(sentence, { ...context, today }).map(({ date, amount }) => `${String(date).slice(5)} ${String(amount)}`);
    expect(at("週一到週五午餐每天100", "2026-12-26")).toEqual(["12-21 100", "12-22 100", "12-23 100", "12-24 100", "12-25 100"]);
    expect(at("從週一到週五午餐每天100", "2026-12-23")).toEqual(["12-14 100", "12-15 100", "12-16 100", "12-17 100", "12-18 100"]);
    expect(at("這週一到週五午餐每天100", "2026-12-23")).toEqual(["12-21 100", "12-22 100", "12-23 100"]);
    expect(at("上週一到五每天早餐50午餐100", "2026-12-23")).toHaveLength(10);
    expect(at("這禮拜每天早餐50", "2026-12-22")).toEqual(["12-21 50", "12-22 50"]);
    expect(at("12/1到12/3停車每天200", "2026-12-26")).toEqual(["12-01 200", "12-02 200", "12-03 200"]);
    expect(at("這三天午餐各90", "2026-12-26")).toEqual(["12-24 90", "12-25 90", "12-26 90"]);
    expect(parseLedgerSentence("週一到週三出差住宿5000", { ...context, today: "2026-12-26" })).toEqual([expect.objectContaining({ date: "2026-12-21", itemName: "出差住宿", amount: "5000" })]);
    expect(at("這禮拜買菜800", "2026-12-26")).toEqual(["12-26 800"]);
  });

  test("reads which way the money went in longer sentences", () => {
    expect(first("昨天買的衣服退了1200")).toMatchObject({ kind: "income", amount: "1200" });
    expect(first("報帳下來兩千三")).toMatchObject({ kind: "income", amount: "2300" });
    expect(read("中午吃火鍋每個人450我先幫大家刷卡總共1800")).toHaveLength(1);
    expect(first("中午吃火鍋每個人450我先幫大家付總共1800")).toMatchObject({ itemName: "火鍋", amount: "1800", note: "每人 450" });
    const shared = parseLedgerSentence("午餐120小明欠我60", context);
    expect(shared).toEqual([expect.objectContaining({ itemName: "午餐", amount: "120", note: "小明欠我 60" })]);
  });

  test("reads a service fee, half a dollar, and a price for each of a weight", () => {
    expect(first("牛排580加一成服務費")).toMatchObject({ itemName: "牛排", amount: "638" });
    expect(first("買菜八百七十三塊半")).toMatchObject({ amount: "873.5" });
    expect(first("午餐80元半糖綠茶")).toMatchObject({ amount: "80" });
    expect(first("水果一斤60買兩斤")).toMatchObject({ itemName: "水果兩斤", amount: "120" });
    expect(first("去加油站加了95加滿共1350")).toMatchObject({ itemName: "加油", amount: "1350" });
    expect(first("每週三鋼琴課800")).toMatchObject({ date: "2026-12-23", itemName: "鋼琴課", amount: "800", repeats: "prompt-next-cycle", repeatEvery: "week" });
    expect(first("每年保險費12000")).toMatchObject({ itemName: "保險費", repeats: "prompt-next-cycle", repeatEvery: "year" });
    expect(first("每個月房租12000")).not.toHaveProperty("repeatEvery");
    expect(first("水費600每兩個月繳一次")).toMatchObject({ itemName: "水費", amount: "600", repeatEvery: "two-months" });
    expect(first("每三個月管理費4500")).toMatchObject({ itemName: "管理費", amount: "4500", repeatEvery: "quarter" });
    expect(first("每半年牌照稅5000")).toMatchObject({ itemName: "牌照稅", repeatEvery: "half-year" });
    expect(first("保險費年繳12000")).toMatchObject({ itemName: "保險費", repeatEvery: "year" });
    expect(first("每年五月所得稅30000")).toMatchObject({ date: "2026-05-01", itemName: "所得稅", amount: "30000", repeatEvery: "year" });
    expect(first("每月5日薪水45000")).toMatchObject({ date: "2026-12-05", itemName: "薪水", repeats: "prompt-next-cycle" });
    expect(first("每週日用品300")).toMatchObject({ date: "2026-12-26", itemName: "日用品", repeatEvery: "week" });
    expect(first("晚餐每天150")).toMatchObject({ category: "晚餐", amount: "150" });
    expect(parseLedgerSentence("每週一三五健身100", context).map(({ date, itemName, amount, repeatEvery }) => [date, itemName, amount, repeatEvery]))
      .toEqual([["2026-12-21", "健身", "100", "week"], ["2026-12-23", "健身", "100", "week"], ["2026-12-25", "健身", "100", "week"]]);
    expect(first("每週一五百")).toMatchObject({ date: "2026-12-21", amount: "500" });
    expect(first("每週一到週五午餐每天100")).not.toHaveProperty("repeats");
  });

  test("keeps money put aside out of the spending", () => {
    for (const sentence of ["存錢5000", "存5000", "昨天存了5000"]) {
      expect(parseLedgerSentence(sentence, context)).toEqual([expect.objectContaining({ kind: "transfer", amount: "5000", transferAccount: "" })]);
    }
    expect(parseLedgerSentence("全家咖啡45跟御飯糰35", context)[1]).toMatchObject({ itemName: "御飯糰", amount: "35" });
    expect(parseLedgerSentence("保險費12000自動扣款", context)[0]).toMatchObject({ itemName: "保險費" });
  });

  test("writes one lunch on each of two days", () => {
    const entries = parseLedgerSentence("昨天跟今天午餐各100", context);
    expect(entries.map(({ date, itemName, amount }) => [date, itemName, amount])).toEqual([["2026-12-25", "午餐", "100"], ["2026-12-26", "午餐", "100"]]);
  });

  test("counts only what the user paid", () => {
    expect(first("三個人吃燒肉2400平分")).toMatchObject({ amount: "800", note: "三個人平分，全部 2400" });
    expect(first("房租我跟室友平分12000")).toMatchObject({ itemName: "房租", amount: "6000" });
    expect(first("晚餐1000朋友付300")).toMatchObject({ amount: "700", note: "朋友付 300，全部 1000" });
    expect(read("家庭聚餐3200爸爸付的")).toEqual([]);
    expect(read("家庭聚餐3200爸爸付的，飲料50")).toHaveLength(1);
    expect(first("晚餐3200我付的")).toMatchObject({ amount: "3200" });
    expect(first("幫媽媽付的藥費500")).toMatchObject({ kind: "expense", amount: "500" });
  });

  test("knows money that came in", () => {
    for (const sentence of ["退稅3200", "退押金5000", "中彩券1000", "撿到100", "公司付的薪水52000", "老闆付我加班費2000"]) {
      expect(first(sentence)).toMatchObject({ kind: "income" });
    }
    expect(first("付押金10000")).toMatchObject({ kind: "expense" });
    expect(first("中午買彩券100")).toMatchObject({ kind: "expense" });
  });

  test("pays off a card instead of spending on it again", () => {
    const accounts = [{ name: "現金" }, { name: "台新" }, { name: "玉山信用卡" }];
    expect(first("繳玉山信用卡8800", { accounts })).toMatchObject({ kind: "transfer", transferAccount: "玉山信用卡", amount: "8800" });
    expect(first("還玉山卡5200從台新", { accounts })).toMatchObject({ kind: "transfer", account: "台新", transferAccount: "玉山信用卡" });
    expect(first("用玉山信用卡繳電話費499", { accounts })).toMatchObject({ kind: "expense", account: "玉山信用卡", itemName: "電話費" });
    expect(first("刷卡繳保險費5000", { accounts })).toMatchObject({ kind: "expense", itemName: "保險費" });
  });

  test("does not take a price in another currency for the usual one", () => {
    expect(first("淘寶人民幣50")).toMatchObject({ amount: "", note: "人民幣 50", itemName: "淘寶" });
    expect(first("100日圓")).toMatchObject({ amount: "", note: "日圓 100" });
    expect(first("美金20", { accounts: [{ name: "現金", currency: "TWD" }, { name: "外幣", currency: "USD" }] })).toMatchObject({ amount: "20", account: "外幣" });
    expect(first("換美金3000")).toMatchObject({ amount: "3000" });
  });

  test("reads a price glued to a shop's name", () => {
    expect(first("foodpanda289")).toMatchObject({ counterparty: "foodpanda", amount: "289" });
    expect(first("KTV2500")).toMatchObject({ itemName: "KTV", amount: "2500" });
    expect(first("B12維他命300")).toMatchObject({ itemName: "B12維他命", amount: "300" });
    expect(read("民宿2晚5600")).toHaveLength(1);
  });

  test("names what was bought, without the way it was said", () => {
    expect(first("去加油站加了八百塊")).toMatchObject({ itemName: "加油", amount: "800" });
    expect(first("去便利商店買了茶葉蛋75")).toMatchObject({ counterparty: "便利商店", itemName: "茶葉蛋" });
    expect(first("跟朋友唱歌我出了500")).toMatchObject({ counterparty: "朋友", itemName: "唱歌" });
    expect(first("跟同事去吃火鍋每個人付了450")).toMatchObject({ counterparty: "同事", itemName: "火鍋" });
    expect(parseLedgerSentence("早餐50+午餐100", context).map(({ itemName }) => itemName)).toEqual(["早餐", "午餐"]);
  });

  test("reads the short ways people end a sentence", () => {
    const card = { ...context, accounts: [{ name: "現金" }, { name: "台新信用卡" }] };
    for (const said of ["晚餐 287 台新", "晚餐六百四台新", "晚餐287用台新"]) expect(first(said, card), said).toMatchObject({ account: "台新信用卡", category: "晚餐" });
    expect(first("台新大樓停車80", card)).toMatchObject({ account: "", amount: "80" });
    expect(parseLedgerSentence("高鐵台北到台中700來回1400", context).map(({ itemName, amount }) => [itemName, amount])).toEqual([["高鐵台北到台中", "1400"]]);
    expect(first("早餐店蛋餅加奶茶70")).toMatchObject({ counterparty: "早餐店", itemName: "蛋餅加奶茶", category: "早餐" });
    expect(first("晚餐AA350")).toMatchObject({ amount: "350", category: "晚餐" });
    expect(first("房租一萬二轉帳從台銀", { ...context, accounts: [{ name: "臺灣銀行" }] })).toMatchObject({ itemName: "房租", amount: "12000", account: "臺灣銀行" });
  });

  test("takes every filler off the end, however often it was said", () => {
    expect(first("我買咖啡我先付了大概100")).toMatchObject({ itemName: "咖啡", amount: "100" });
    expect(first("爆米花120")).toMatchObject({ itemName: "爆米花" });
    // One rule for all of them tried every way to divide this, and froze the page.
    const start = performance.now();
    expect(first(`午餐100${"我付了".repeat(60)}象`)).toMatchObject({ amount: "100" });
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test("reads every way of sharing a price, and of getting money back", () => {
    for (const said of ["唱歌2500我出一半", "唱歌2500一半是我出的", "唱歌2500小明付一半", "唱歌2500跟小明一人一半"]) expect(first(said), said).toMatchObject({ itemName: "唱歌", amount: "1250", note: "我出一半，全部 2500" });
    for (const said of ["小明還我500", "小明還錢500", "收到小明還的錢500", "退押金500", "退稅500", "衣服退掉了500", "跟爸爸借500", "爸爸借我500"]) expect(first(said), said).toMatchObject({ kind: "income", amount: "500" });
    for (const said of ["退貨運費60", "退款手續費15", "給小孩零用錢500", "付員工薪水500"]) expect(first(said), said).toMatchObject({ kind: "expense" });
  });
});

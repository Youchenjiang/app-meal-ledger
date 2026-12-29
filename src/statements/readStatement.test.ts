import { describe, expect, it } from "vitest";
import { linesFrom, type StatementLine } from "./lines";
import { maskLayout, maskText } from "./maskLayout";
import { readStatement } from "./readStatement";

const TODAY = "2026-12-26";

/** Lines as `left|text`, or `text>right` for what lines up on the right. */
function page(...rows: string[][]): StatementLine[] {
  return rows.map((cells, index) => ({
    page: 1,
    top: 40 + index * 18,
    height: 10,
    cells: cells.map((cell) => {
      const left = /^(\d+)\|(.+)$/u.exec(cell);
      if (left) return { text: left[2], left: Number(left[1]), right: Number(left[1]) + left[2].length * 9 };
      const [text, right] = cell.split(">");
      return { text, left: Number(right) - text.length * 6, right: Number(right) };
    }),
  }));
}

const DEPOSIT = ["40|日期", "110|摘要", "支出>300", "存入>380", "餘額>460", "475|備註"];
const summary = (lines: StatementLine[]) => {
  const { entries, ...rest } = readStatement(lines, TODAY);
  return { ...rest, entries: entries.map(({ date, amount, direction, purpose, party }) => `${date} ${direction} ${amount} ${purpose} ${party}`.trim()) };
};

describe("readStatement", () => {
  it("reads the newest row first when the statement does", () => {
    const { entries, check } = summary(page(DEPOSIT,
      ["40|115/11/25", "110|VISA消費", "88>300", "1,912>460", "475|全家"],
      ["40|115/11/01", "110|薪資", "2,000>380", "2,000>460"]));
    expect(check).toBe("agrees");
    expect(entries).toEqual(["2026-11-01 in 2000 income", "2026-11-25 out 88 purchase 全家"]);
  });

  it("says when an amount does not fit the balance", () => {
    expect(summary(page(DEPOSIT,
      ["40|115/11/01", "110|薪資", "2,000>380", "2,000>460"],
      ["40|115/11/25", "110|VISA消費", "88>300", "1,000>460"])).check).toBe("differs");
  });

  it("does not compare the balances of two accounts", () => {
    expect(summary(page(DEPOSIT,
      ["40|115/11/01", "110|刷卡", "100>300", "900>460"], ["40|115/11/02", "110|刷卡", "100>300", "800>460"],
      DEPOSIT, ["40|115/11/01", "110|刷卡", "5>300", "70,000>460"])).check).toBe("agrees");
  });

  it("leaves out an account in another currency, and counts it", () => {
    const { entries, foreign } = summary(page(["40|幣別:美金"], DEPOSIT, ["40|115/11/01", "110|轉出", "10.50>300", "89.50>460"],
      ["40|幣別:新台幣"], DEPOSIT, ["40|115/11/02", "110|刷卡", "100>300", "900>460"]));
    expect({ entries, foreign }).toEqual({ entries: ["2026-11-02 out 100 purchase"], foreign: 1 });
  });

  it("puts December on the year before a statement that closes in January", () => {
    expect(summary(page(["40|帳單月份:116年01月"], ["40|消費日", "150|商店名稱", "台幣金額>540"],
      ["40|12/30", "150|全聯", "350>540"], ["40|01/03", "150|全家", "60>540"])).entries)
      .toEqual(["2026-12-30 out 350 purchase 全聯", "2027-01-03 out 60 purchase 全家"]);
  });

  it("does not take a paid card bill for a refund, or for spending", () => {
    expect(summary(page(["40|消費日", "150|商店名稱", "台幣金額>540"], ["40|11/03", "150|自動扣繳", "-5,000>540"])).entries)
      .toEqual(["2026-11-03 in 5000 transfer 自動扣繳"]);
    expect(summary(page(DEPOSIT, ["40|115/11/03", "110|信用卡費", "5,000>300", "100>460"])).entries)
      .toEqual(["2026-11-03 out 5000 transfer"]);
  });

  it("does not take a branch code for an amount", () => {
    expect(summary(page(["40|日期", "110|摘要", "支出>300", "餘額>380", "400|分行"], ["40|115/11/03", "110|刷卡", "50>300", "100>380", "400|0123"])).entries)
      .toEqual(["2026-11-03 out 50 purchase"]);
  });

  it("reads rows without a heading by their balances", () => {
    expect(summary(page(["40|2026/11/03", "150|中油", "900>400", "9,100>480"], ["40|2026/11/06", "150|退款", "1,000>400", "10,100>480"])))
      .toMatchObject({ check: "agrees", entries: ["2026-11-03 out 900 purchase 中油", "2026-11-06 in 1000 refund 退款"] });
  });

  it("joins a long name that runs on under its row", () => {
    expect(summary(page(["40|消費日", "150|商店名稱", "台幣金額>540"], ["40|11/03", "150|很長很長的", "60>540"], ["150|店名"])).entries)
      .toEqual(["2026-11-03 out 60 purchase 很長很長的 店名"]);
  });

  it("goes by a word such as 借 or 存入 where the amounts share one column", () => {
    expect(summary(page(["40|日期", "110|摘要", "200|借貸別", "金額>340", "400|備註"],
      ["40|115/11/01", "110|薪資", "200|貸", "50,000>340", "400|公司"], ["40|115/11/03", "110|消費", "200|借", "1,280>340", "400|全聯"])).entries)
      .toEqual(["2026-11-01 in 50000 income 公司", "2026-11-03 out 1280 purchase 全聯"]);
  });

  it("takes a minus for spending on an account that writes both signs", () => {
    expect(summary(page(["40|日期", "110|摘要", "金額>340", "400|備註"],
      ["40|115/11/01", "110|薪資", "+50,000>340", "400|公司"], ["40|115/11/03", "110|消費", "-1,280>340", "400|全聯"])).entries)
      .toEqual(["2026-11-01 in 50000 income 公司", "2026-11-03 out 1280 purchase 全聯"]);
  });

  it("parts numbers that stand too close to their neighbours", () => {
    const close = (text: string, left: number) => ({ text, left, right: left + [...text].reduce((sum, letter) => sum + (letter > "\u2e80" ? 10 : 5), 0) });
    const lines = [
      [close("日期", 40), close("摘要", 110), close("支出", 200), close("餘額", 250), close("備註", 280)],
      [close("115/11/01 薪資", 40), close("5,000 公司", 245)],
      [close("115/11/02 消費", 40), close("1,280.00 3,720 全聯 2 店", 200)],
    ].map((cells, index) => ({ page: 1, top: 40 + index * 18, height: 10, cells }));
    expect(summary(lines).entries).toContain("2026-11-02 out 1280 purchase 全聯 2 店");
  });

  it("reads dates in three cells, and short ones without a slash", () => {
    expect(summary(page(["40|年月日", ...DEPOSIT.slice(1)], ["40|115", "64|11", "82|01", "110|薪資", "5,000>380", "5,000>460"], ["40|115 11 03", "110|消費", "280>300", "4,720>460"])))
      .toMatchObject({ check: "agrees", entries: ["2026-11-01 in 5000 income", "2026-11-03 out 280 purchase"] });
    expect(summary(page(["40|消費日", "150|商店名稱", "台幣金額>540"], ["40|11-03", "150|全聯", "350>540"], ["40|1104", "150|全家", "60>540"])).entries)
      .toEqual(["2026-11-03 out 350 purchase 全聯", "2026-11-04 out 60 purchase 全家"]);
  });

  it("reads an amount with stars before it, and keeps a card number out of a name", () => {
    expect(summary(page(["40|消費日", "150|商店名稱", "台幣金額>540"], ["40|11/03", "150|全聯", "***350>540"], ["150|卡號末四碼 1234"])).entries)
      .toEqual(["2026-11-03 out 350 purchase 全聯"]);
  });

  it("counts a row whose amount has no place, instead of passing over it", () => {
    expect(summary(page(DEPOSIT, ["40|115/11/01", "110|消費X1,280Y"]))).toMatchObject({ entries: [], unread: 1 });
  });

  it("finds nothing in a letter", () => {
    expect(summary(page(["40|親愛的客戶您好"], ["40|請於 115/11/30 前更新資料"], ["40|0800-000-000"]))).toMatchObject({ entries: [], unread: 0 });
  });
});

describe("linesFrom", () => {
  it("joins letters that stand together, and keeps columns apart", () => {
    const letter = (text: string, left: number, top = 100) => ({ text, left, top, width: 10, height: 10 });
    expect(linesFrom([letter("聯", 50), letter("全", 40), letter("350", 200, 101), letter("下", 40, 120)], 1).map(({ cells }) => cells.map(({ text }) => text)))
      .toEqual([["全聯", "350"], ["下"]]);
  });
});

describe("maskLayout", () => {
  it("covers names, shops, letters, and every number, and keeps what banks print", () => {
    expect(maskText("戶名:王小明 帳號:012-345 115年11月 全聯福利中心 PCHOME 1,280 餘額")).toBe("戶名:〇〇〇 帳號:000-000 000年00月 〇〇〇〇〇〇 xxxxxx 0,000 餘額");
    expect(maskText("年月明")).toBe("〇〇〇");
    expect(maskLayout(page(["40|日期", "110|王小明", "1,234>300"]))).toBe("1p 1l\n1/40 [40-58] 日期 [110-137] 〇〇〇 [270-300] 0,000");
  });

  it("keeps a printed word whose letters stand apart, and covers a name that does", () => {
    expect(maskText("帳 戶 餘 額")).toBe("帳 戶 餘 額");
    expect(maskText("王 小 明")).toBe("〇 〇 〇");
    // 備 and 註 of two different words are not 備註.
    expect(maskText("設備 註冊")).toBe("〇〇 〇〇");
  });

  it("shows the tables on later pages, and counts rows that look alike", () => {
    const cover = Array.from({ length: 80 }, () => ["40|親愛的客戶"]);
    const rows = Array.from({ length: 30 }, (_, index) => [`40|115/11/${String(index + 1).padStart(2, "0")}`, "110|王小明", "1,234>300"]);
    const layout = maskLayout(page(...cover, DEPOSIT, ...rows));
    expect(layout).toContain("日期 [110-128] 摘要");
    expect(layout).toContain("000/00/00");
    expect(layout.split("\n").length).toBeLessThan(30);
    expect(layout).not.toMatch(/王|小|明|親|客/u);
  });
});

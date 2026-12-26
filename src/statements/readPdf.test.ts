// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openStatement, type PdfReaderFiles } from "./readPdf";
import { readStatement } from "./readStatement";

// The files are made up: no real person, account, or purchase is in them. Their
// letters are named by number, the way many Taiwanese statements are written.
const PASSWORD = "TEST1234";
const reader: PdfReaderFiles = {
  worker: `${process.cwd()}/node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs`,
  characterMaps: `${process.cwd()}/node_modules/pdfjs-dist/cmaps/`,
};
const file = (name: string) => new Uint8Array(readFileSync(`src/statements/fixtures/${name}.pdf`));

describe("opening a statement", () => {
  it("asks for the password, and says when it is wrong", async () => {
    expect(await openStatement(file("deposit"), undefined, reader)).toEqual({ kind: "password", wrong: false });
    expect(await openStatement(file("deposit"), "guess", reader)).toEqual({ kind: "password", wrong: true });
  });

  it("reads a deposit statement, and checks it against its balances", async () => {
    const opened = await openStatement(file("deposit"), PASSWORD, reader);
    if (opened.kind !== "lines") throw new Error(opened.kind);
    const { entries, check, unread } = readStatement(opened.lines, "2026-12-26");
    expect({ check, unread }).toEqual({ check: "agrees", unread: 0 });
    expect(entries.map(({ date, amount, direction, purpose, party }) => [date, amount, direction, purpose, party])).toEqual([
      ["2026-11-03", "350", "out", "purchase", "全聯"],
      ["2026-11-05", "30000", "in", "income", "測試公司"],
      ["2026-11-08", "3000", "out", "withdrawal", "ATM"],
      ["2026-11-08", "5", "out", "purchase", ""],
      ["2026-11-10", "12000", "out", "transfer", "房東"],
      ["2026-11-12", "169", "out", "purchase", "麥當勞"],
      ["2026-11-20", "1280", "out", "purchase", "台灣電力"],
      ["2026-11-21", "12", "in", "income", ""],
    ]);
  });

  it("reads a card statement, and checks it against its total", async () => {
    const opened = await openStatement(file("card"), PASSWORD, reader);
    if (opened.kind !== "lines") throw new Error(opened.kind);
    const { entries, check } = readStatement(opened.lines, "2026-12-26");
    expect(check).toBe("agrees");
    expect(entries.map(({ date, amount, purpose, party }) => [date, amount, purpose, party])).toEqual([
      ["2026-11-02", "350", "purchase", "全聯福利中心"],
      ["2026-11-05", "215", "purchase", "UBER *TRIP"],
      ["2026-11-09", "652", "purchase", "OPENAI *CHATGPT"],
      ["2026-11-15", "1280", "purchase", "PCHOME 線上購物"],
      ["2026-11-16", "1280", "refund", "PCHOME 線上購物"],
      ["2026-11-28", "95", "purchase", "街角咖啡"],
    ]);
  });

  it("says what is wrong with a file it cannot read", async () => {
    expect(await openStatement(file("picture"), undefined, reader)).toEqual({ kind: "no-text" });
    expect(await openStatement(new TextEncoder().encode("<html></html>"), undefined, reader)).toEqual({ kind: "not-pdf" });
    expect(await openStatement(new TextEncoder().encode("%PDF-1.7 cut off"), undefined, reader)).toEqual({ kind: "broken" });
  });
});

import { chineseNumber, findDate, parseLedgerSentence } from "./localParse";
import { parseSpokenDate, type ModeBCorrectionContext, type ModeBField } from "./modeB";

const KIND_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/轉帳|轉出|轉到|提款|領錢|儲值|transfer/iu, "轉帳"],
  [/收入|薪水|賺|收到|入帳|income/iu, "收入"],
  [/支出|花|買|付|繳|消費|expense/iu, "支出"],
];

function spokenAmount(said: string): string {
  const alone = chineseNumber(said.replace(/元整|塊錢|元|塊|圓/gu, ""));
  if (alone !== null) return alone > 0 ? String(alone) : "";
  const read = parseLedgerSentence(said, { accounts: [], categories: [], today: "2000-01-01" });
  const amount = read.length === 1 ? read[0].amount : "";
  return typeof amount === "string" ? amount : "";
}

/** The one listed name that was said, alone or with words around it. */
function spokenName(said: string, names: readonly string[]): string {
  const lower = said.toLocaleLowerCase();
  const exact = names.find((name) => name.toLocaleLowerCase() === lower);
  if (exact) return exact;
  const inside = names.filter((name) => name.length >= 2 && lower.includes(name.toLocaleLowerCase()));
  const longest = [...inside].sort((a, b) => b.length - a.length)[0];
  return inside.every((name) => longest.includes(name)) ? longest ?? "" : "";
}

/**
 * Reads one spoken answer on the device: 兩百五十 for an amount, 上禮拜五 for a
 * day. Empty when it is not sure, and then the model may be asked.
 */
export function readSpokenField(field: ModeBField, raw: string, { accounts, categories, today }: Pick<ModeBCorrectionContext, "accounts" | "categories" | "today">): string {
  const said = raw.normalize("NFKC").replace(/臺/gu, "台").replace(/[。、!?]/gu, " ").replace(/,$/u, "").trim();
  if (field === "amount") return spokenAmount(said);
  if (field === "date") return parseSpokenDate(said, today) ?? findDate(said, today)?.date ?? "";
  if (field === "kind") return KIND_WORDS.find(([words]) => words.test(said))?.[1] ?? "";
  if (field === "account" || field === "transferAccount") return spokenName(said, accounts.map(({ name }) => name));
  if (field === "category") return spokenName(said, categories);
  return "";
}

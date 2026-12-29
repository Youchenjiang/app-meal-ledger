import { findDate } from "../ai/localParse";
import { ledgerDateKey } from "./ledgerGroups";
import type { LocalLedgerRecord } from "./records";

/** 臺 and 台, full width and half width, are the same to someone who looks for a word. */
function plain(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/臺/gu, "台");
}

/** Whether one typed word is about this entry: a name, its exact amount, or its day or month. */
function wordTest(word: string, today: string): (record: LocalLedgerRecord, text: string) => boolean {
  const digits = word.replace(/^(?:nt)?\$/u, "").replace(/[,元塊]/gu, "");
  const amount = /^\d+(?:\.\d+)?$/u.test(digits) ? Number(digits) : null;
  const found = findDate(word, today);
  const day = found?.matched === word ? found.date : null;
  const month = /^(\d{1,2})月(?:份)?$/u.exec(word)?.[1].padStart(2, "0");
  return (record, text) => text.includes(word)
    || (amount !== null && (Number(record.amount) === amount || Number(record.destinationAmount || Number.NaN) === amount))
    || (day !== null && ledgerDateKey(record) === day)
    || (month !== undefined && ledgerDateKey(record).slice(5, 7) === month);
}

/** The entries every typed word is about: 全聯 牛奶, 1280 or 12/20. */
export function searchRecords(records: readonly LocalLedgerRecord[], query: string, today: string): LocalLedgerRecord[] {
  const words = plain(query).split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...records];
  const tests = words.map((word) => wordTest(word, today));
  const whole = words.join(" ");
  return records.filter((record) => {
    const text = plain([record.counterparty, record.category, record.itemName, record.accountName, record.transferAccountName, record.reason, record.note, ...record.tags ?? []].filter(Boolean).join("\n"));
    return text.includes(whole) || tests.every((test) => test(record, text));
  });
}

import { knownShop } from "../ai/bankText";
import { categorize, KNOWN_SHOPS, type LocalParseContext } from "../ai/localParse";
import type { NormalizedImportRow } from "../importExport/rowValidation";
import type { LocalAccount } from "../manualLedger/accounts";
import { calculateAccountBalances } from "../manualLedger/balances";
import { ledgerDateKey } from "../manualLedger/ledgerGroups";
import { isOpeningBalance } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { StatementEntry, StatementReading } from "./readStatement";

// Turns what a statement lists into rows the importer can write.

export type StatementChoice = {
  entry: StatementEntry;
  /** An entry of the ledger that looks like the same money. */
  recorded: LocalLedgerRecord | null;
  category: string;
  /** Whether it can be written at all, and how. */
  kind: "expense" | "income" | "transfer" | null;
};

const DAY_MS = 86_400_000;
// A bank can book a purchase some days after it was made, and people sometimes
// write one down a day or two late.
const BOOKED_LATER_DAYS = 5;
const WRITTEN_LATER_DAYS = 2;

function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

function sameWay(entry: StatementEntry, record: LocalLedgerRecord): boolean {
  if (record.kind === "transfer") return true;
  return entry.direction === "out" ? record.kind === "expense" : record.kind === "income" || record.kind === "refund" || record.kind === "fund-addition";
}

/**
 * Finds the ledger entry each row most likely repeats: the same amount within a
 * few days. An entry answers for one row only, so three coffees at the same
 * price against one written coffee leave two to add.
 */
export function findRecorded(entries: readonly StatementEntry[], records: readonly LocalLedgerRecord[], currency: string): Map<number, LocalLedgerRecord> {
  const byAmount = new Map<number, LocalLedgerRecord[]>();
  for (const record of records) {
    if (record.recordState === "voided" || record.currency !== currency) continue;
    const amount = Number(record.amount);
    byAmount.set(amount, [...(byAmount.get(amount) ?? []), record]);
  }
  const pairs = entries.flatMap((entry) => (byAmount.get(Number(entry.amount)) ?? []).flatMap((record) => {
    const late = daysFrom(record.localDate, entry.date);
    if (!sameWay(entry, record) || !(late <= BOOKED_LATER_DAYS && late >= -WRITTEN_LATER_DAYS)) return [];
    const sameShop = Boolean(entry.party) && record.counterparty.toLocaleLowerCase() === entry.party.toLocaleLowerCase();
    return [{ entry, record, distance: Math.abs(late) - (sameShop ? 0.5 : 0) }];
  })).sort((a, b) => a.distance - b.distance);

  const found = new Map<number, LocalLedgerRecord>();
  const used = new Set<string>();
  for (const { entry, record } of pairs) {
    if (found.has(entry.id) || used.has(record.id)) continue;
    found.set(entry.id, record);
    used.add(record.id);
  }
  return found;
}

export function cashAccount(accounts: readonly LocalAccount[], except: string): LocalAccount | undefined {
  return accounts.find((account) => account.name !== except && !account.closedAt && /現金|錢包|cash|wallet/iu.test(account.name));
}

function kindFor(entry: StatementEntry, hasCash: boolean): StatementChoice["kind"] {
  // Money taken out of a machine is still the user's, so it is never spending.
  if (entry.purpose === "withdrawal") return hasCash ? "transfer" : null;
  return entry.direction === "out" ? "expense" : "income";
}

export function choicesFor({ entries, records, accounts, account, categories, history, today }: {
  entries: readonly StatementEntry[];
  records: readonly LocalLedgerRecord[];
  accounts: readonly LocalAccount[];
  account: { name: string; currency: string };
  categories: readonly string[];
  history: LocalParseContext["history"];
  today: string;
}): StatementChoice[] {
  const recorded = findRecorded(entries, records, account.currency);
  const used = (history ?? []).map(({ counterparty }) => counterparty).filter((name) => name.length >= 2);
  const hasCash = cashAccount(accounts, account.name)?.currency === account.currency;
  return entries.map((read) => {
    const entry = { ...read, party: knownShop(read.party, used) ?? knownShop(read.party, KNOWN_SHOPS) ?? read.party };
    const text = [entry.party, entry.summary].filter(Boolean).join(" ");
    const income = entry.direction === "in";
    const guess = categorize(entry.purpose === "refund" ? "退款" : text, income, itemOf(entry), entry.party, { accounts: [], categories, today, history });
    return { entry, recorded: recorded.get(entry.id) ?? null, category: guess.category, kind: kindFor(entry, hasCash) };
  });
}

const PLAIN_SUMMARY = /^(?:visa|debit|金融卡|信用卡|簽帳|簽帳金融卡|國內|國外|卡片|一般|線上|網路)*(?:消費|刷卡|簽帳|扣款|購物|交易)(?:扣款|消費)?$/iu;

/** 手續費 says what was paid for; 金融卡消費 only says how. */
function itemOf(entry: StatementEntry): string {
  return PLAIN_SUMMARY.test(entry.summary.replace(/\s/gu, "")) ? "" : entry.summary;
}

export function titleOf(entry: StatementEntry): string {
  return entry.party || entry.summary;
}

export function importRowFor(choice: StatementChoice, category: string, account: { name: string; currency: string }, cash: LocalAccount | undefined): NormalizedImportRow | null {
  const { entry, kind } = choice;
  if (!kind) return null;
  const row: NormalizedImportRow = {
    kind,
    date: entry.date,
    account: account.name,
    amount: entry.amount,
    currency: account.currency,
    source_label: "statement",
  };
  if (kind === "transfer") {
    if (!cash) return null;
    return { ...row, target_account: cash.name, target_amount: entry.amount, target_currency: cash.currency };
  }
  const item = itemOf(entry);
  if (kind === "income") return { ...row, category, source: titleOf(entry), item_name: "" };
  return { ...row, category, merchant: entry.party, item_name: item };
}

/**
 * What the account must have held before the statement for the ledger to end
 * where the statement does. Null when the account already says what it started
 * with, or the ledger is not short of anything.
 */
export function openingFor({ closing, entries }: Pick<StatementReading, "closing" | "entries">, account: LocalAccount, records: readonly LocalLedgerRecord[]): NormalizedImportRow | null {
  if (!closing) return null;
  if (records.some((record) => record.accountId === account.id && record.recordState !== "voided" && isOpeningBalance(record))) return null;
  const until = records.filter((record) => ledgerDateKey(record) <= closing.date);
  const [{ balance }] = calculateAccountBalances([account], until);
  const missing = Number((closing.balance - balance).toFixed(2));
  if (!(missing > 0)) return null;
  const date = entries.reduce((first, entry) => entry.date < first ? entry.date : first, closing.date);
  return { kind: "fund-addition", date, account: account.name, amount: missing.toString(), currency: account.currency, source: "Initial funds", source_label: "statement" };
}

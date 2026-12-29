import { knownShop } from "../ai/bankText";
import { billedCard, categorize, FALLBACK_EXPENSE_CATEGORY, KNOWN_SHOPS, type LocalParseContext } from "../ai/localParse";
import type { NormalizedImportRow } from "../importExport/rowValidation";
import type { LocalAccount } from "../manualLedger/accounts";
import { calculateAccountBalances } from "../manualLedger/balances";
import { ledgerDateKey } from "../manualLedger/ledgerGroups";
import { isOpeningBalance } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { StatementEntry, StatementReading } from "./readStatement";
import { walletIn } from "./wallets";

// Turns what a statement lists into rows the importer can write.

export type StatementChoice = {
  entry: StatementEntry;
  /** An entry of the ledger that looks like the same money. */
  recorded: LocalLedgerRecord | null;
  category: string;
  /** The wallet that paid, when the statement names that and no shop. */
  wallet: string;
  /** The user's own account the money went to or came from, or empty. */
  other: string;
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

const nameOf = (party: string, item: string) => (party || item).toLocaleLowerCase();

/**
 * The same price at the same shop on the last days of one statement and the
 * first days of the next was paid twice. What a statement says has the bank's
 * own date, so it is only the same money when this one covers that day too.
 */
function fromNextStatement(entry: StatementEntry, record: LocalLedgerRecord, account: string, days: readonly string[]): boolean {
  return record.sourceLabel === "statement" && record.accountName === account
    && nameOf(record.counterparty, record.itemName) === nameOf(entry.party, itemOf(entry))
    && !(record.localDate >= days[0] && record.localDate <= days[days.length - 1]);
}

/**
 * Finds the ledger entry each row most likely repeats: the same amount within a
 * few days. An entry answers for one row only, so three coffees at the same
 * price against one written coffee leave two to add.
 */
export function findRecorded(entries: readonly StatementEntry[], records: readonly LocalLedgerRecord[], currency: string, account = ""): Map<number, LocalLedgerRecord> {
  const days = entries.map(({ date }) => date).sort((a, b) => a.localeCompare(b));
  const byAmount = new Map<number, LocalLedgerRecord[]>();
  for (const record of records) {
    if (record.recordState === "voided" || record.currency !== currency) continue;
    const amount = Number(record.amount);
    byAmount.set(amount, [...(byAmount.get(amount) ?? []), record]);
  }
  const pairs = entries.flatMap((entry) => (byAmount.get(Number(entry.amount)) ?? []).flatMap((record) => {
    const late = daysFrom(record.localDate, entry.date);
    if (!sameWay(entry, record) || fromNextStatement(entry, record, account, days) || !(late <= BOOKED_LATER_DAYS && late >= -WRITTEN_LATER_DAYS)) return [];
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

/** The accounts money of this one can have moved to or from. */
export function otherAccounts(accounts: readonly LocalAccount[], account: { name: string; currency: string }): LocalAccount[] {
  return accounts.filter(({ name, currency, closedAt }) => name !== account.name && currency === account.currency && !closedAt);
}

/**
 * Money taken out of a machine, put on a card, or paid for a card bill is still
 * the user's. A bank named in a transfer can be anybody's, so that is asked.
 */
function movedTo(entry: StatementEntry, others: readonly LocalAccount[]): string {
  if (entry.direction === "in") return "";
  if (entry.purpose === "withdrawal") return others.find(({ name }) => /現金|錢包|cash|wallet/iu.test(name))?.name ?? "";
  const text = [entry.summary, entry.party, entry.detail].join(" ").toLocaleLowerCase();
  if (entry.purpose === "transfer") return billedCard(text, others)?.name ?? "";
  if (!/加值|儲值/u.test(text)) return "";
  return others.find(({ name }) => {
    const card = name.replace(/卡$/u, "").toLocaleLowerCase();
    return card.length >= 2 && text.includes(card);
  })?.name ?? "";
}

/** The same row with the money moved to or from this account, or to none of the user's. */
export function withOther(choice: Omit<StatementChoice, "kind">, other: string): StatementChoice {
  if (other) return { ...choice, other, kind: "transfer" };
  if (choice.entry.purpose === "withdrawal") return { ...choice, other, kind: null };
  return { ...choice, other, kind: choice.entry.direction === "out" ? "expense" : "income" };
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
  // What one wallet payment was for says nothing about the next.
  const learned = (history ?? []).filter(({ counterparty }) => !walletIn(counterparty));
  const used = learned.map(({ counterparty }) => counterparty).filter((name) => name.length >= 2);
  const others = otherAccounts(accounts, account);
  const named = entries.map((read) => ({ ...read, party: walletIn(read.party) || (knownShop(read.party, used) ?? knownShop(read.party, KNOWN_SHOPS) ?? read.party) }));
  const recorded = findRecorded(named, records, account.currency, account.name);
  return named.map((entry) => {
    const wallet = walletIn(entry.party);
    const text = [entry.party, entry.summary].filter(Boolean).join(" ");
    const income = entry.direction === "in";
    const guess = categorize(entry.purpose === "refund" ? "退款" : text, income, itemOf(entry), entry.party, { accounts: [], categories, today, history: learned });
    return withOther({ entry, wallet, recorded: recorded.get(entry.id) ?? null, category: guess.category, other: "" }, movedTo(entry, others));
  });
}

const PLAIN_SUMMARY = [
  /^(?:visa|debit|金融卡|信用卡|簽帳|國內|國外|卡片|一般|線上|網路)*(?:消費|刷卡|簽帳|扣款|購物|交易)(?:扣款|消費)?$/iu,
  /^(?:跨行|網路|行動)*轉帳(?:支取|存入|支出|扣款)?$/u,
];

/** 手續費 says what was paid for; 金融卡消費 and 轉帳支取 only say how. */
function itemOf(entry: StatementEntry): string {
  const summary = entry.summary.replace(/\s/gu, "");
  return PLAIN_SUMMARY.some((words) => words.test(summary)) ? "" : entry.summary;
}

export function titleOf(entry: StatementEntry): string {
  return entry.party || entry.summary;
}

/** What the user says a wallet payment was for: a shop the app knows, or anything else as the item. */
export function namedAs(text: string, { categories, history, today }: Pick<LocalParseContext, "categories" | "history" | "today">): { merchant: string; item: string; category: string } {
  const said = text.trim();
  const learned = (history ?? []).filter(({ counterparty }) => !walletIn(counterparty));
  const merchant = knownShop(said, learned.map(({ counterparty }) => counterparty).filter((name) => name.length >= 2)) ?? knownShop(said, KNOWN_SHOPS) ?? "";
  const item = merchant && said.length <= merchant.length ? "" : said;
  const { category } = said ? categorize(said, false, item, merchant, { accounts: [], categories, today, history: learned }) : { category: "" };
  return { merchant, item, category: category === FALLBACK_EXPENSE_CATEGORY ? "" : category };
}

export function importRowFor(choice: StatementChoice, category: string, account: { name: string; currency: string }, named?: { merchant: string; item: string }): NormalizedImportRow | null {
  const { entry, kind, other } = choice;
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
    const [from, to] = entry.direction === "out" ? [account.name, other] : [other, account.name];
    return { ...row, account: from, target_account: to, target_amount: entry.amount, target_currency: account.currency };
  }
  const item = itemOf(entry);
  if (kind === "income") return { ...row, category, source: titleOf(entry), item_name: "" };
  return { ...row, category, merchant: named?.merchant || entry.party, item_name: named?.item || item };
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
  // Also when the balance is not a number.
  if (!(missing > 0)) return null;
  const date = entries.reduce((first, entry) => entry.date < first ? entry.date : first, closing.date);
  return { kind: "fund-addition", date, account: account.name, amount: missing.toString(), currency: account.currency, source: "Initial funds", source_label: "statement" };
}

import type { LocalAccount } from "./accounts";
import type { LocalLedgerRecord } from "./records";

/**
 * "unknown" is an account that went below zero only because nobody ever said
 * what it held, "owed" is a card with purchases still to pay for.
 */
export type BalanceMeaning = "unknown" | "owed" | "money";

const PREPAID = /悠遊|一卡通|愛金|icash|金融|提款|簽帳|儲值|禮物|會員|debit|gift|easycard|ipass/iu;
const CARD = /信用卡|(?:卡$)|credit/iu;

/** Accounts opened from a sentence have no type, so their name has to do. */
export function isCreditCard({ accountType, name }: Pick<LocalAccount, "accountType" | "name">): boolean {
  return accountType ? accountType === "card" : CARD.test(name.trim()) && !PREPAID.test(name);
}

function saidWhatItHeld(accountId: string, records: readonly LocalLedgerRecord[]): boolean {
  return records.some((record) => record.accountId === accountId && record.recordState !== "voided" && (record.kind === "fund-addition" || record.kind === "adjustment"));
}

export function balanceMeaning(account: Pick<LocalAccount, "id" | "accountType" | "name">, balance: number, records: readonly LocalLedgerRecord[]): BalanceMeaning {
  if (balance >= 0) return "money";
  if (isCreditCard(account)) return "owed";
  return saidWhatItHeld(account.id, records) ? "money" : "unknown";
}

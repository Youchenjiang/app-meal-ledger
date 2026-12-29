import { guessCategory, FALLBACK_EXPENSE_CATEGORY } from "../ai/localParse";
import { captureHistory } from "../ai/captureDefaults";
import { withUnknownNames, type TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "../manualLedger/accounts";
import { createOfficialRecordBundle, updateOfficialRecord, voidOfficialRecord, type LocalAuditEvent, type LocalLedgerRecord } from "../manualLedger/records";
import type { Purchase, Settled } from "./bridge";

/** The tag of an entry that still lacks a name for what was bought. */
export const WAITING_TAG = "待補";
const PREFIX = "record-visa-";

export const recordIdOf = (purchaseId: string) => `${PREFIX}${purchaseId}`;
export const purchaseIdOf = (recordId: string) => recordId.startsWith(PREFIX) ? recordId.slice(PREFIX.length) : null;

export function isWaiting(record: LocalLedgerRecord): boolean {
  return record.recordState === "active" && purchaseIdOf(record.id) !== null && Boolean(record.tags?.includes(WAITING_TAG));
}

function withoutTag(record: LocalLedgerRecord): LocalLedgerRecord {
  return { ...record, tags: record.tags?.filter((tag) => tag !== WAITING_TAG) };
}

export type TakeOverContext = Readonly<{
  records: readonly LocalLedgerRecord[];
  accounts: LocalAccount[];
  /** The account the card belongs to. Nothing is recorded until there is one. */
  account: LocalAccount | undefined;
  categories: readonly string[];
  userId: string;
  now: string;
  /** Purchases the user said are not the entry they look like. */
  apart?: ReadonlySet<string>;
}>;

export type TakeOver = {
  created: LocalLedgerRecord[];
  updated: LocalLedgerRecord[];
  auditEvents: LocalAuditEvent[];
  /** What the ledger knows and the phone's list does not yet. */
  settled: Settled[];
  /** Purchases that look like an entry the user wrote down; they wait for an answer. */
  alike: { purchase: Purchase; record: LocalLedgerRecord }[];
};

const DAY_MS = 86_400_000;

/** An entry written by hand for the same amount, at most a day away. */
function writtenByHand(purchase: Purchase, records: readonly LocalLedgerRecord[]): LocalLedgerRecord | undefined {
  return records.find((record) => record.recordState === "active" && record.kind === "expense" && record.currency === "TWD"
    && purchaseIdOf(record.id) === null && !record.linkedRecordId
    && Number(record.amount) === Number(purchase.amount)
    && Math.abs(Date.parse(record.localDate) - Date.parse(purchase.date)) <= DAY_MS
    // Two names that differ are two purchases.
    && !(purchase.state === "filled" && !record.itemNameMissing && record.itemName !== purchase.answer));
}

function draftOf(purchase: Purchase, context: TakeOverContext, account: LocalAccount): TransactionDraft {
  const itemName = purchase.state === "filled" ? purchase.answer : "";
  const hour = new Date(purchase.at).getHours();
  const category = guessCategory(itemName, purchase.shop, { categories: context.categories, history: captureHistory(context.records), hour })
    || FALLBACK_EXPENSE_CATEGORY;
  return withUnknownNames({
    id: `visa-${purchase.id}`,
    date: purchase.date,
    account: account.name,
    kind: "expense",
    category,
    counterparty: purchase.shop,
    counterpartyMissing: false,
    itemName,
    itemNameMissing: false,
    transferAccount: "",
    transferMode: "same-currency",
    amount: purchase.amount,
    currency: account.currency,
    destinationAmount: "",
    destinationCurrency: "",
    feeEnabled: false,
    feeAccount: "",
    feeAmount: "",
    feeCurrency: "",
    feeCategory: "",
    refundReason: "",
    refundSubtype: "refund",
    refundLinkedRecordId: "",
    refundExcessHandling: "unclassified",
    recurrenceChoice: "current-cycle-only",
    recurrenceAmountMode: "fixed",
    reason: "",
    timePrecision: "day",
    periodStart: "",
    periodEnd: "",
    note: purchase.foreign,
    tags: purchase.state === "waiting" ? [WAITING_TAG] : [],
    sourceLabel: "card-message",
  });
}

/**
 * Brings the ledger and the phone's list of purchases to the same state. It can
 * run again at any time: an entry is made once, and one the user changed or
 * removed in the ledger is never written over.
 */
export function takeOver(purchases: readonly Purchase[], context: TakeOverContext): TakeOver {
  const result: TakeOver = { created: [], updated: [], auditEvents: [], settled: [], alike: [] };
  const byId = new Map(context.records.map((record) => [record.id, record]));

  for (const purchase of purchases) {
    // Whether it is one purchase or two is the user's to say.
    if (purchase.state === "unsure") continue;
    const record = byId.get(recordIdOf(purchase.id));

    if (!record) {
      if (purchase.state === "removed") continue;
      if (purchase.taken > 0) {
        // It was in the ledger, so the user deleted it there for good.
        result.settled.push({ id: purchase.id, state: "removed" });
        continue;
      }
      if (!context.account || context.account.currency !== "TWD" || !purchase.amount) continue;
      const alike = context.apart?.has(purchase.id) ? undefined : writtenByHand(purchase, context.records);
      if (alike) {
        result.alike.push({ purchase, record: alike });
        continue;
      }
      const draft = draftOf(purchase, context, context.account);
      const bundle = createOfficialRecordBundle(draft, context.accounts, {
        userId: context.userId, recordId: recordIdOf(purchase.id), idempotencyKey: `card-message:${purchase.id}`, createdAt: context.now,
      });
      if (!bundle) continue;
      result.created.push(...bundle.records);
      result.auditEvents.push(...bundle.auditEvents);
      continue;
    }

    if (record.recordState === "voided") {
      if (purchase.state !== "removed") result.settled.push({ id: purchase.id, state: "removed" });
      continue;
    }

    if (purchase.state === "removed") {
      // Only what the phone says for the first time; restoring it later counts.
      if (purchase.taken >= purchase.rev) continue;
      const { record: voided, auditEvent } = voidOfficialRecord(record, context.now);
      result.updated.push(voided);
      result.auditEvents.push(auditEvent);
      continue;
    }

    if (!record.itemNameMissing) {
      // Named in the ledger itself.
      if (purchase.state !== "filled" || purchase.answer !== record.itemName) {
        result.settled.push({ id: purchase.id, state: "filled", answer: record.itemName, shop: record.counterpartyMissing ? "" : record.counterparty });
      }
      if (record.tags?.includes(WAITING_TAG)) result.updated.push(withoutTag(record));
      continue;
    }

    if (purchase.state === "filled") {
      const { record: named, auditEvent } = nameWaiting(record, purchase.answer, context.categories, context.records, context.now);
      result.updated.push(named);
      result.auditEvents.push(auditEvent);
    } else if (purchase.state === "left" && record.tags?.includes(WAITING_TAG)) {
      result.updated.push(withoutTag(record));
    }
  }
  return result;
}

/** Gives a waiting entry its name, and a category that fits it. */
export function nameWaiting(record: LocalLedgerRecord, itemName: string, categories: readonly string[], records: readonly LocalLedgerRecord[], now: string): { record: LocalLedgerRecord; auditEvent: LocalAuditEvent } {
  const shop = record.counterpartyMissing ? "" : record.counterparty;
  const category = record.category === FALLBACK_EXPENSE_CATEGORY
    ? guessCategory(itemName, shop, { categories, history: captureHistory(records), hour: new Date(record.createdAt).getHours() }) || record.category
    : record.category;
  const { record: named, auditEvent } = updateOfficialRecord(record, { itemName, category }, now);
  return { record: withoutTag(named), auditEvent };
}

/** What may be reported as taken over: revisions whose outcome the stored ledger shows. */
export function takenBy(purchases: readonly Purchase[], records: readonly LocalLedgerRecord[]): { id: string; rev: number }[] {
  const byId = new Map(records.map((record) => [record.id, record]));
  return purchases.flatMap((purchase) => {
    if (purchase.taken >= purchase.rev) return [];
    const record = byId.get(recordIdOf(purchase.id));
    const done = purchase.state === "removed"
      ? !record || record.recordState === "voided"
      : Boolean(record) && (purchase.state !== "filled" || record?.itemNameMissing === false);
    return done && purchase.state !== "unsure" ? [{ id: purchase.id, rev: purchase.rev }] : [];
  });
}

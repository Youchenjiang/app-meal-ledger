import type { RepeatEvery, TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import { parseMinorUnits } from "./money";
import { createOfficialRecordBundle, type LocalAuditEvent, type LocalLedgerRecord } from "./records";

// An entry that comes back every month, week or year is carried by its latest occurrence: once
// the next one is recorded it takes the repeat over. A new price or account is
// then what the following month starts from, and older entries stay as they were.

/** An entry this close to the due day, with the same names, is that time's one. */
const SAME_OCCURRENCE_DAYS: Record<RepeatEvery, number> = { week: 3, month: 10, "two-months": 20, quarter: 30, "half-year": 30, year: 30 };
const MONTHS: Record<Exclude<RepeatEvery, "week">, number> = { month: 1, "two-months": 2, quarter: 3, "half-year": 6, year: 12 };
/** Three years of an app nobody opened; past that something else is wrong. */
const MOST_AT_ONCE = 36;

export type DueRepeat = Readonly<{ record: LocalLedgerRecord; date: string }>;

export type RepeatPlan = Readonly<{
  records: LocalLedgerRecord[];
  created: LocalLedgerRecord[];
  auditEvents: LocalAuditEvent[];
  /** What waits for an answer, one per repeat, the oldest day first. */
  due: DueRepeat[];
}>;

type WriteOptions = Readonly<{ userId: string; now: string; newId: () => string }>;

/** The same day some months later, or the last day of a month that is too short for it. */
export function addMonthsClamped(date: string, months: number, wantedDay?: number): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(wantedDay ?? day, lastDay)).padStart(2, "0")}`;
}

/** The day a repeat falls on some times later. */
function repeatDate(date: string, every: RepeatEvery | undefined, times: number, day?: number): string {
  if (every !== "week") return addMonthsClamped(date, times * MONTHS[every ?? "month"], day);
  const [year, month, start] = date.split("-").map(Number);
  return year && month && start ? new Date(Date.UTC(year, month - 1, start + times * 7)).toISOString().slice(0, 10) : date;
}

export function canRepeat(record: LocalLedgerRecord): boolean {
  return (record.kind === "expense" || record.kind === "income" || record.kind === "transfer") && Boolean(record.localDate);
}

/** Whether this entry is the one that carries a repeat, paused or not. */
export function isRepeating(record: LocalLedgerRecord): boolean {
  return record.recordState === "active" && canRepeat(record)
    && (record.recurrenceStatus === "active" || record.recurrenceStatus === "paused");
}

function dayOf(date: string): number {
  return Number(date.slice(8, 10));
}

/** The first day of the repeat after the entry that has not gone by yet. */
export function firstRepeatDate(date: string, today: string, day = dayOf(date), every?: RepeatEvery): string {
  if (!date) return date;
  let times = 1;
  while (repeatDate(date, every, times, day) < today) times += 1;
  return repeatDate(date, every, times, day);
}

/**
 * When a repeat comes back. An entry from before the app wrote the day down
 * counts from its own date, and only its latest missed day is worth asking about.
 */
export function nextRepeatDate(record: LocalLedgerRecord, today: string): string {
  if (record.repeatNext) return record.repeatNext;
  const { localDate, repeatEvery } = record;
  let next = repeatDate(localDate, repeatEvery, 1);
  for (let times = 2; repeatDate(localDate, repeatEvery, times) <= today; times += 1) next = repeatDate(localDate, repeatEvery, times);
  return next;
}

/** The time after this one. */
export function repeatAfter(record: LocalLedgerRecord, date: string): string {
  return repeatDate(date, record.repeatEvery, 1, record.repeatDay ?? dayOf(record.localDate));
}

/**
 * Writes down when a new or changed entry comes back. Nothing is filled in for
 * the past: a repeat that starts, or goes on after a pause, starts from today.
 */
export function withRepeatDate(record: LocalLedgerRecord, before: LocalLedgerRecord | null, today: string): LocalLedgerRecord {
  if (record.recurrenceStatus !== "active" || !canRepeat(record)) return record;
  const started = before?.recurrenceStatus !== "active";
  // Paying a little late moves that entry, not the day the repeat is due.
  const moved = before !== null && before.localDate !== record.localDate && !record.repeatOf;
  const otherwise = (before?.repeatEvery ?? "month") !== (record.repeatEvery ?? "month");
  if (!started && !moved && !otherwise) return record;
  const day = moved ? dayOf(record.localDate) : record.repeatDay ?? dayOf(record.localDate);
  return { ...record, repeatDay: day, repeatNext: firstRepeatDate(record.localDate, today, day, record.repeatEvery) };
}

function follow(source: LocalLedgerRecord, date: string): Pick<LocalLedgerRecord, "recurrenceChoice" | "recurrenceAmountMode" | "recurrenceStatus" | "repeatOf" | "repeatDay" | "repeatNext" | "repeatEvery"> {
  const repeatDay = source.repeatDay ?? dayOf(source.localDate);
  return {
    recurrenceChoice: source.recurrenceChoice,
    recurrenceAmountMode: source.recurrenceAmountMode,
    recurrenceStatus: "active",
    repeatOf: source.id,
    repeatDay,
    repeatNext: repeatAfter(source, date),
    ...(source.repeatEvery ? { repeatEvery: source.repeatEvery } : {}),
  };
}

// Handing the repeat on is bookkeeping of this device; the entry itself did not
// change, so it gets no new version and nothing has to be sent.
function handOver(records: LocalLedgerRecord[], sourceId: string): LocalLedgerRecord[] {
  return records.map((record) => record.id === sourceId ? { ...record, recurrenceStatus: "inactive" } : record);
}

function repeatDraft(source: LocalLedgerRecord, date: string, amount: string, records: readonly LocalLedgerRecord[], accounts: readonly LocalAccount[]): TransactionDraft {
  const nameOf = (id: string, fallback: string) => accounts.find((account) => account.id === id)?.name ?? fallback;
  const fee = records.some((record) => record.linkedRecordId === source.id && record.recordState === "active");
  return {
    id: "repeat",
    date,
    account: nameOf(source.accountId, source.accountName),
    kind: source.kind,
    category: source.category,
    counterparty: source.counterparty,
    counterpartyMissing: source.counterpartyMissing,
    itemName: source.itemName,
    itemNameMissing: source.itemNameMissing,
    transferAccount: nameOf(source.transferAccountId, source.transferAccountName),
    transferMode: source.transferMode,
    amount,
    currency: source.currency,
    destinationAmount: source.destinationAmount,
    destinationCurrency: source.destinationCurrency,
    feeEnabled: fee,
    feeAccount: fee ? nameOf(source.feeAccountId, source.feeAccountName) : "",
    feeAmount: fee ? source.feeAmount : "",
    feeCurrency: fee ? source.feeCurrency : "",
    feeCategory: fee ? source.feeCategory : "",
    refundReason: "",
    refundSubtype: "refund",
    refundLinkedRecordId: "",
    refundExcessHandling: "unclassified",
    recurrenceChoice: "current-cycle-only",
    recurrenceAmountMode: "fixed",
    reason: source.reason,
    timePrecision: "day",
    periodStart: "",
    periodEnd: "",
    // A note or an event is about the month it was written in.
    note: "",
    tags: source.tags,
  };
}

/** The same entry on another day, ready to save: a coffee bought again. */
export function draftAgain(source: LocalLedgerRecord, id: string, date: string, records: readonly LocalLedgerRecord[], accounts: readonly LocalAccount[]): TransactionDraft {
  return { ...repeatDraft(source, date, source.amount, records, accounts), id };
}

/** Records one occurrence and lets it carry the repeat, or returns null when the entry is no longer valid. */
export function recordRepeat(
  records: LocalLedgerRecord[],
  source: LocalLedgerRecord,
  date: string,
  amount: string,
  accounts: LocalAccount[],
  { userId, now, newId }: WriteOptions,
): { records: LocalLedgerRecord[]; created: LocalLedgerRecord[]; auditEvents: LocalAuditEvent[] } | null {
  const id = newId();
  const bundle = createOfficialRecordBundle(repeatDraft(source, date, amount, records, accounts), accounts, {
    userId,
    recordId: `record-repeat-${id}`,
    idempotencyKey: `repeat:${id}`,
    createdAt: now,
    feeRecordId: `record-repeat-${id}-fee`,
  });
  if (!bundle) return null;
  const [record, ...rest] = bundle.records;
  const created = [{ ...record, ...follow(source, date) }, ...rest];
  return { records: [...handOver(records, source.id), ...created], created, auditEvents: bundle.auditEvents };
}

/** Passes over one time and keeps the repeat. */
export function skipRepeat(records: LocalLedgerRecord[], sourceId: string, date: string): LocalLedgerRecord[] {
  return records.map((record) => {
    if (record.id !== sourceId) return record;
    const repeatDay = record.repeatDay ?? dayOf(record.localDate);
    return { ...record, repeatDay, repeatNext: repeatAfter(record, date) };
  });
}

/**
 * Gives the repeat back when the occurrence that carries it is deleted, so
 * deleting one month does not end the rest. One the app records by itself goes
 * on with the next month, or it would write the deleted one straight back; one
 * it asks about is asked again.
 */
export function returnRepeat(records: LocalLedgerRecord[], deletedId: string): LocalLedgerRecord[] {
  const deleted = records.find((record) => record.id === deletedId);
  const source = deleted?.repeatOf ? records.find((record) => record.id === deleted.repeatOf && record.recordState === "active") : undefined;
  if (!deleted || !source || !isRepeating(deleted)) return records;
  const repeatNext = deleted.recurrenceChoice === "auto-record-next-cycle" ? deleted.repeatNext : deleted.localDate;
  return records.map((record) => {
    if (record.id === deleted.id) return { ...record, recurrenceStatus: "inactive" };
    if (record.id !== source.id) return record;
    return { ...record, recurrenceChoice: deleted.recurrenceChoice, recurrenceAmountMode: deleted.recurrenceAmountMode, recurrenceStatus: deleted.recurrenceStatus, repeatDay: deleted.repeatDay, repeatEvery: deleted.repeatEvery, repeatNext };
  });
}

function daysBetween(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

function namesOf(record: LocalLedgerRecord): string {
  if (record.kind === "transfer") return record.transferAccountId;
  const item = record.itemNameMissing ? "" : record.itemName.trim();
  const shop = record.counterpartyMissing ? "" : record.counterparty.trim();
  return item || shop ? `${item}\n${shop}`.toLocaleLowerCase() : "";
}

/** Whether two entries are the same repeating thing, such as the rent paid from one account. */
export function repeatsSameEntry(a: LocalLedgerRecord, b: LocalLedgerRecord): boolean {
  return a.kind === b.kind && a.accountId === b.accountId && a.category === b.category && namesOf(a) === namesOf(b);
}

// The user may already have written this month's one down by hand.
function alreadyRecorded(records: readonly LocalLedgerRecord[], source: LocalLedgerRecord, date: string): LocalLedgerRecord | undefined {
  const names = namesOf(source);
  if (!names) return undefined;
  return records.find((record) => record.id !== source.id
    && record.recordState === "active"
    && !isRepeating(record)
    && record.kind === source.kind
    && record.accountId === source.accountId
    && record.localDate > source.localDate
    && daysBetween(record.localDate, date) <= SAME_OCCURRENCE_DAYS[source.repeatEvery ?? "month"]
    && namesOf(record) === names
    && (source.recurrenceAmountMode === "variable" || parseMinorUnits(record.amount, record.currency) === parseMinorUnits(source.amount, source.currency)));
}

/**
 * Everything repeating that has come due: what the user asked to have recorded is
 * recorded, the rest is listed to ask about. Returns the same list when there is
 * nothing to write.
 */
export function planRepeats(
  records: LocalLedgerRecord[],
  accounts: LocalAccount[],
  today: string,
  options: WriteOptions & Readonly<{ allows?: (before: LocalLedgerRecord[], after: LocalLedgerRecord[]) => boolean }>,
): RepeatPlan {
  let current = records;
  const created: LocalLedgerRecord[] = [];
  const auditEvents: LocalAuditEvent[] = [];
  const due: DueRepeat[] = [];
  const openAccount = (id: string) => accounts.some((account) => account.id === id && !account.closedAt);
  // Entries from before the app kept its word get asked about once first.
  const isAutomatic = (source: LocalLedgerRecord) => source.recurrenceChoice === "auto-record-next-cycle" && source.repeatNext !== undefined
    && openAccount(source.accountId) && (source.kind !== "transfer" || openAccount(source.transferAccountId));

  for (const first of records.filter((record) => isRepeating(record) && record.recurrenceStatus === "active")) {
    let source = first;
    for (let turn = 0; turn < MOST_AT_ONCE; turn += 1) {
      const date = nextRepeatDate(source, today);
      if (date > today) break;
      const found = alreadyRecorded(current, source, date);
      if (found) {
        const taken = { ...found, ...follow(source, date) };
        current = handOver(current, source.id).map((record) => record.id === found.id ? taken : record);
        source = taken;
        continue;
      }
      const written = isAutomatic(source) ? recordRepeat(current, source, date, source.amount, accounts, options) : null;
      if (!written || options.allows?.(current, written.records) === false) {
        due.push({ record: source, date });
        break;
      }
      current = written.records;
      created.push(...written.created);
      auditEvents.push(...written.auditEvents);
      source = written.created[0];
    }
  }

  due.sort((a, b) => a.date.localeCompare(b.date));
  return { records: current, created, auditEvents, due };
}

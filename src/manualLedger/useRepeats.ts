import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { localToday } from "../appShell/dates";
import { t } from "../i18n";
import type { LocalAccount } from "./accounts";
import { belowZeroReason, type NegativeBalancePolicy } from "./negativeBalance";
import type { LocalAuditEvent, LocalLedgerRecord } from "./records";
import { planRepeats, recordRepeat, skipRepeat, type DueRepeat } from "./repeats";

const noticeStorageKey = "mealledger.repeats.recorded";

function readNotice(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(noticeStorageKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** Today, also after the app was left open or in the background overnight. */
function useToday(): string {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const check = () => setToday(localToday());
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}

export type Repeats = Readonly<{
  due: readonly DueRepeat[];
  /** What was recorded and not looked at yet, whether by itself or on a tap. */
  recorded: readonly LocalLedgerRecord[];
  /** Returns why it cannot be recorded, or null once it is. */
  record: (sourceId: string, date: string, amount: string) => string | null;
  skip: (sourceId: string, date: string) => void;
  dismiss: () => void;
}>;

export function useRepeats({ records, setRecords, accounts, userId, negativeBalancePolicy, onWritten }: Readonly<{
  records: LocalLedgerRecord[];
  setRecords: Dispatch<SetStateAction<LocalLedgerRecord[]>>;
  accounts: LocalAccount[];
  userId: string;
  negativeBalancePolicy: NegativeBalancePolicy;
  onWritten: (created: LocalLedgerRecord[], auditEvents: LocalAuditEvent[]) => void;
}>): Repeats {
  const today = useToday();
  const [notice, setNotice] = useState<readonly string[]>(readNotice);
  useEffect(() => {
    try {
      window.localStorage.setItem(noticeStorageKey, JSON.stringify(notice));
    } catch {
      // Only the message is lost; the entries are in the ledger.
    }
  }, [notice]);

  const plan = useMemo(() => planRepeats(records, accounts, today, {
    userId,
    now: new Date().toISOString(),
    newId: () => crypto.randomUUID(),
    allows: negativeBalancePolicy === "reject" ? (before, after) => belowZeroReason(accounts, before, after) === null : undefined,
  }), [accounts, negativeBalancePolicy, records, today, userId]);

  const written = useCallback((created: LocalLedgerRecord[], auditEvents: LocalAuditEvent[]) => {
    onWritten(created, auditEvents);
    setNotice((current) => [...current, ...created.filter((record) => !record.linkedRecordId).map((record) => record.id)]);
  }, [onWritten]);
  const writtenRef = useRef(written);
  writtenRef.current = written;
  const lastPlan = useRef<typeof plan | null>(null);
  useEffect(() => {
    if (plan.records === records || lastPlan.current === plan) return;
    lastPlan.current = plan;
    setRecords(plan.records);
    if (plan.created.length > 0) writtenRef.current(plan.created, plan.auditEvents);
  }, [plan, records, setRecords]);

  return {
    due: plan.due,
    recorded: useMemo(() => records.filter((record) => record.recordState === "active" && notice.includes(record.id)), [notice, records]),
    record: (sourceId, date, amount) => {
      const source = records.find((item) => item.id === sourceId);
      const result = source && recordRepeat(records, source, date, amount, accounts, { userId, now: new Date().toISOString(), newId: () => crypto.randomUUID() });
      if (!result) return t("repeat.cannotRecord");
      const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, result.records) : null;
      if (reason) return reason;
      setRecords(result.records);
      // The message is about this tap; what came before it has been seen.
      setNotice([]);
      written(result.created, result.auditEvents);
      return null;
    },
    skip: (sourceId, date) => setRecords((current) => skipRepeat(current, sourceId, date)),
    dismiss: () => setNotice([]),
  };
}

import { createContext } from "react";
import type { LocalLedgerRecord } from "./records";

const DAYS = 90;
const MOST = 5;
/** A short list is read at a glance, so it is left as it is. */
const LONG_LIST = 8;

/** The categories written down most in the last 90 days, the most frequent first. */
export function usualCategories(records: readonly LocalLedgerRecord[], today: string): string[] {
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - DAYS);
  const from = since.toISOString().slice(0, 10);
  const uses = new Map<string, number>();
  for (const record of records) {
    if (record.recordState === "voided" || record.linkedRecordId || !record.category || record.localDate < from) continue;
    uses.set(record.category, (uses.get(record.category) ?? 0) + 1);
  }
  return [...uses].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]).slice(0, MOST).map(([name]) => name);
}

/** The offered categories in two parts; null when the list is short or nothing stands out. */
export function splitUsual(categories: readonly string[], usual: readonly string[]): { usual: string[]; rest: string[] } | null {
  const first = usual.filter((name) => categories.includes(name));
  if (categories.length <= LONG_LIST || first.length < 2) return null;
  return { usual: first, rest: categories.filter((name) => !first.includes(name)) };
}

export const UsualCategories = createContext<readonly string[]>([]);

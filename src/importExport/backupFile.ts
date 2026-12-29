import type { LocalLedgerRecord } from "../manualLedger/records";
import { localToday } from "../appShell/dates";
import { serializeCleanCsv } from "../manualLedger/export";
import { inAndroidApp, shareFromApp } from "../purchases/shareFile";

// Until someone signs in, the ledger exists on one device only. A copy sent to
// a drive or a mail of theirs survives a lost phone, and can be imported again.

const LAST = "mealledger.last-backup-file";
const LATER = "mealledger.backup-later";
const DAY = 24 * 60 * 60 * 1000;
const WORTH_ASKING = 20;
const DAYS_BETWEEN = 14;
const DAYS_BEFORE_FIRST = 3;

const readTime = (key: string): number => Date.parse(window.localStorage.getItem(key) ?? "") || 0;
const writeNow = (key: string, now: number) => {
  try {
    window.localStorage.setItem(key, new Date(now).toISOString());
  } catch {
    // Without room for the date the question only comes back sooner.
  }
};

/** Entries no other place has: not in the cloud, and newer than the last copy. */
export function onlyHere(records: readonly LocalLedgerRecord[]): number {
  const last = readTime(LAST);
  return records.filter((record) => record.recordState === "active" && record.status === "local-only"
    && (Date.parse(record.updatedAt ?? record.createdAt) || 0) > last).length;
}

/** How many entries to offer a copy of, or 0 while there is no reason to ask. */
export function entriesToBackUp(records: readonly LocalLedgerRecord[], now = Date.now()): number {
  const count = onlyHere(records);
  if (count < WORTH_ASKING || now - readTime(LATER) < DAYS_BETWEEN * DAY) return 0;
  const last = readTime(LAST);
  if (last) return now - last >= DAYS_BETWEEN * DAY ? count : 0;
  const first = Math.min(...records.map((record) => Date.parse(record.createdAt) || now));
  return now - first >= DAYS_BEFORE_FIRST * DAY ? count : 0;
}

export function backedUp(now = Date.now()): void {
  writeNow(LAST, now);
}

export function askLater(now = Date.now()): void {
  writeNow(LATER, now);
}

export function download(content: BlobPart, fileName: string, type: string): void {
  if (inAndroidApp) {
    // The share sheet says by itself when it cannot open.
    shareFromApp(new Blob([content], { type }), fileName).catch(() => undefined);
    return;
  }
  if (!window.URL.createObjectURL) return;
  const url = window.URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.URL.revokeObjectURL(url);
}

/**
 * Hands a copy to the phone's own share sheet, where a drive or a mail can take
 * it, and downloads it where there is none. Says which, or null when the user
 * closed the sheet.
 */
export async function saveCopy(records: LocalLedgerRecord[]): Promise<"shared" | "downloaded" | null> {
  const name = `mealledger-${localToday()}.csv`;
  const content = serializeCleanCsv(records);
  if (inAndroidApp) {
    await shareFromApp(new Blob([content], { type: "text/csv" }), name);
    backedUp();
    return "shared";
  }
  const file = new File([content], name, { type: "text/csv" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      backedUp();
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return null;
    }
  }
  download(content, name, "text/csv;charset=utf-8");
  backedUp();
  return "downloaded";
}

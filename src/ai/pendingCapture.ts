import type { ModeBField } from "./modeB";
import type { AiDraftSuggestion, AiSuggestionInput } from "./parse";

const PENDING_KEY = "mealledger.capture.pending";
const STEPS_KEY = "mealledger.capture.steps";

/** What 新增 holds before it is saved: entries waiting for a tap, and typed text. */
export type PendingCapture = { text: string; entries: AiSuggestionInput[] };

/**
 * Reads what was left unsaved, so leaving the page (or the phone closing the
 * app) does not lose it. Entries are stored as their input and parsed again on
 * return, because accounts and categories may have changed in between.
 */
export function readPendingCapture(): PendingCapture {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PENDING_KEY) ?? "null") as Partial<PendingCapture> | null;
    return {
      text: typeof stored?.text === "string" ? stored.text : "",
      entries: Array.isArray(stored?.entries) ? stored.entries.filter((entry) => entry !== null && typeof entry === "object") : [],
    };
  } catch {
    return { text: "", entries: [] };
  }
}

export function writePendingCapture(text: string, suggestions: readonly AiDraftSuggestion[]): void {
  try {
    if (!text.trim() && suggestions.length === 0) {
      window.localStorage.removeItem(PENDING_KEY);
      return;
    }
    // An entry without a date means the day it was said, not the day it is
    // read back, so the resolved date is stored.
    const entries = suggestions.map(({ input, draft }) => ({ ...input, date: draft?.date ?? input.date }));
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({ text, entries }));
  } catch {
    // Best effort: without storage the entries still work until the page closes.
  }
}

/** The fields of 逐欄口說 answered so far, and the one that comes next. */
export type PendingSteps = { values: Partial<Record<ModeBField, string>>; step: number };

export function readPendingSteps(): PendingSteps {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STEPS_KEY) ?? "null") as Partial<PendingSteps> | null;
    const values = Object.fromEntries(Object.entries(stored?.values ?? {}).filter(([, value]) => typeof value === "string"));
    const step = stored?.step;
    if (typeof step !== "number" || !Number.isInteger(step) || step < 0) return { values: {}, step: 0 };
    return { values, step: Math.min(step, Object.keys(values).length) };
  } catch {
    return { values: {}, step: 0 };
  }
}

export function writePendingSteps({ values, step }: PendingSteps): void {
  try {
    if (Object.keys(values).length === 0) window.localStorage.removeItem(STEPS_KEY);
    else window.localStorage.setItem(STEPS_KEY, JSON.stringify({ values, step }));
  } catch {
    // Best effort: without storage the answers still last until the page closes.
  }
}

/** Waiting entries know their account by name, so a renamed one is renamed here too. */
export function renamePendingAccount(previous: string, name: string): void {
  const renamed = <T>(value: T) => value === previous ? name : value;
  const { values, step } = readPendingSteps();
  writePendingSteps({
    values: Object.fromEntries(Object.entries(values).map(([field, value]) => [field, field === "account" || field === "transferAccount" ? renamed(value) : value])),
    step,
  });

  const { text, entries } = readPendingCapture();
  if (entries.length === 0) return;
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify({
      text,
      entries: entries.map((entry) => ({ ...entry, account: renamed(entry.account), transferAccount: renamed(entry.transferAccount) })),
    }));
  } catch {
    // Best effort, like the rest of this store: the entry then asks for an account.
  }
}

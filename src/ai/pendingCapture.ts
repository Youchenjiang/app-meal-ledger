import type { AiDraftSuggestion, AiSuggestionInput } from "./parse";

const PENDING_KEY = "mealledger.capture.pending";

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

import { t } from "../i18n";
import type { CloudMutationError } from "./contracts";

export type CloudFailureCode = "transport" | "ownership" | "validation" | "conflict" | "idempotency";

export type CloudFailure = {
  code: CloudFailureCode;
  /** What the user reads. */
  message: string;
  /** What the cloud answered, for whoever looks into it. */
  detail?: string;
  retryable: boolean;
  table: string;
};

export function classifyCloudError(error: CloudMutationError, table: string): CloudFailure {
  const code = error.code ?? "";
  const failed = (failure: CloudFailureCode, message: string, retryable = false): CloudFailure => ({ code: failure, message: t(message, { code }), detail: error.message, retryable, table });
  if (code === "42501" || code === "PGRST301") {
    return failed("ownership", "cloud.refusedOwner");
  }
  if (code === "23505" || code === "23514" || code === "22P02") {
    return failed("validation", "cloud.refused");
  }
  if (code === "version_conflict" || code === "ME002") {
    return failed("conflict", "status.conflictReview");
  }
  if (code === "idempotency_hash_mismatch" || code === "ME001") {
    return failed("idempotency", "cloud.refused");
  }
  // A code of the database means the cloud was reached and answered, as when it
  // lacks a table or a function this app expects. Saying which one lets a
  // screenshot explain it.
  const answered = /^(?:PGRST\d+|[0-9A-Z]{5})$/u.test(code);
  return failed("transport", answered ? "cloud.unexpected" : "cloud.unreachable", true);
}

const longestWaitMs = 5 * 60_000;

/** Waits twice as long after each try, up to five minutes. It never gives up: a phone can be out of reach for days. */
export function nextRetryAt(attempt: number, now: Date): string {
  const delayMs = Math.min(longestWaitMs, 1_000 * 2 ** Math.max(0, attempt - 1));
  return new Date(now.getTime() + delayMs).toISOString();
}

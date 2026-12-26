import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalAuditEvent, LocalLedgerRecord } from "../manualLedger/records";
import type { TransactionDraft } from "../appShell/drafts";

export type CloudRow = Record<string, unknown>;

export type CloudReferenceMap = {
  accountIds: Record<string, string>;
  categoryIds?: Record<string, string>;
  merchantIds?: Record<string, string>;
  eventIds?: Record<string, string>;
  tagIds?: Record<string, string>;
  mediaIds?: Record<string, string>;
  ledgerRecordIds?: Record<string, string>;
  refundAllocations?: Record<string, Array<{ originalRecordId: string; amount: string; currency: string }>>;
};

export type CloudMappingIssue = {
  code: "invalid-money" | "missing-reference" | "missing-refund-allocation" | "invalid-date";
  field: string;
  message: string;
};

export type CloudMappingResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: CloudMappingIssue[] };

export type CloudRecordBundle = {
  ledgerRecord: CloudRow;
  transferDetails?: CloudRow;
  refundLinks: CloudRow[];
  ledgerRecordTags: CloudRow[];
  auditEvents: CloudRow[];
};

export type CloudMealBundle = {
  mealEntry: CloudRow;
  transactionLinks: CloudRow[];
  mediaLinks: CloudRow[];
};

export type CloudPersistenceInput = {
  userId: string;
  timezone?: string;
  accounts?: LocalAccount[];
  record?: LocalLedgerRecord;
  draft?: TransactionDraft;
  auditEvents?: LocalAuditEvent[];
};

export type CloudMutationError = {
  message: string;
  code?: string;
  details?: string;
};

export type CloudMutationResult = {
  data?: unknown;
  error: CloudMutationError | null;
};

export type CloudReadResult = {
  data?: CloudRow | null;
  error: CloudMutationError | null;
};

export type CloudFilter = {
  eq(column: string, value: unknown): CloudFilter;
  maybeSingle(): PromiseLike<CloudReadResult> | CloudReadResult;
};

export type CloudTable = {
  upsert(values: CloudRow | CloudRow[], options?: { onConflict?: string; ignoreDuplicates?: boolean }):
    PromiseLike<CloudMutationResult> | CloudMutationResult;
  select(columns?: string): CloudFilter;
  /** Takes the rows with this value out of the table for good. */
  remove(column: string, value: unknown): PromiseLike<CloudMutationResult> | CloudMutationResult;
};

/** Reads whole tables. The rows are the signed-in user's own; row level security sees to that. */
export type CloudReader = {
  rows(table: string, columns: string, orderBy: string[]):
    PromiseLike<{ data: CloudRow[]; error: CloudMutationError | null }>;
};

export type CloudPersistenceClient = {
  from(table: string): CloudTable;
  rpc?(name: string, args: Record<string, unknown>): PromiseLike<CloudMutationResult> | CloudMutationResult;
};

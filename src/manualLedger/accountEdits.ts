import type { TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "./accounts";
import { updateOfficialRecord, type LocalAuditEvent, type LocalLedgerRecord } from "./records";

export type AccountPatch = Pick<LocalAccount, "name" | "accountType" | "closedAt">;

/** Every entry the account appears in: as its own, or as the other end or the fee of a transfer. */
export function recordsOfAccount(records: readonly LocalLedgerRecord[], accountId: string): LocalLedgerRecord[] {
  return records.filter((record) => record.accountId === accountId
    || (record.kind === "transfer" && record.transferAccountId === accountId)
    || (Boolean(record.feeAccountId) && record.feeAccountId === accountId));
}

function draftUses(draft: TransactionDraft, name: string): boolean {
  return draft.account === name || draft.transferAccount === name || (draft.feeEnabled && draft.feeAccount === name);
}

/** An account with entries or drafts holds history, voided entries included, so only an unused one can go. */
export function isAccountUnused(account: LocalAccount, records: readonly LocalLedgerRecord[], drafts: readonly TransactionDraft[]): boolean {
  return recordsOfAccount(records, account.id).length === 0 && !drafts.some((draft) => draftUses(draft, account.name));
}

/**
 * Entries carry the name of their account beside its id, and the cloud knows
 * accounts by name, so a new name is an edit of every entry that shows it.
 */
export function renameAccountInRecords(
  records: readonly LocalLedgerRecord[],
  accountId: string,
  name: string,
  now: string,
): { records: LocalLedgerRecord[]; auditEvents: LocalAuditEvent[] } {
  const auditEvents: LocalAuditEvent[] = [];
  const affected = new Set(recordsOfAccount(records, accountId).map((record) => record.id));
  const next = records.map((record) => {
    if (!affected.has(record.id)) return record;
    const result = updateOfficialRecord(record, {
      ...(record.accountId === accountId ? { accountName: name } : {}),
      ...(record.transferAccountId === accountId ? { transferAccountName: name } : {}),
      ...(record.feeAccountId === accountId ? { feeAccountName: name } : {}),
    }, now);
    auditEvents.push(result.auditEvent);
    return result.record;
  });
  return { records: next, auditEvents };
}

/** Drafts know accounts only by name. */
export function renameAccountInDrafts(drafts: readonly TransactionDraft[], previous: string, name: string): TransactionDraft[] {
  const renamed = (value: string) => value === previous ? name : value;
  return drafts.map((draft) => ({
    ...draft,
    account: renamed(draft.account),
    transferAccount: renamed(draft.transferAccount),
    feeAccount: renamed(draft.feeAccount),
  }));
}

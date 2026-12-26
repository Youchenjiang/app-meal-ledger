import { missingCounterpartyLabel, missingItemNameLabel } from "../appShell/drafts";
import type { LocalAccount } from "../manualLedger/accounts";
import { minorUnitsToText } from "../manualLedger/money";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { CloudReader, CloudRow } from "./contracts";
import { cloudAccountId, cloudRecordId, restoredAccountId } from "./mappers";

export type CloudBackup = {
  accounts: CloudRow[];
  records: CloudRow[];
  transfers: CloudRow[];
  refundLinks: CloudRow[];
  categories: CloudRow[];
  events: CloudRow[];
  tags: CloudRow[];
  recordTags: CloudRow[];
};

type BackupTable = { part: keyof CloudBackup; table: string; columns: string; orderBy: string[] };

const backupTables: BackupTable[] = [
  { part: "accounts", table: "accounts", columns: "id,name,currency,account_type,allow_negative_balance,disabled_at,deleted_at", orderBy: ["created_at", "id"] },
  {
    part: "records",
    table: "ledger_records",
    columns: "id,kind,record_state,local_date,time_precision,period_start,period_end,account_id,amount_minor,currency,category_id,merchant_text,item_name,source,reason,event_id,source_label,note,version,idempotency_key,deleted_at,created_at,updated_at",
    orderBy: ["created_at", "id"],
  },
  { part: "transfers", table: "transfer_details", columns: "ledger_record_id,destination_account_id,destination_amount_minor,destination_currency,fee_ledger_record_id", orderBy: ["ledger_record_id"] },
  { part: "refundLinks", table: "refund_links", columns: "refund_record_id,original_record_id,refund_subtype,difference_kind", orderBy: ["refund_record_id", "original_record_id"] },
  { part: "categories", table: "categories", columns: "id,name", orderBy: ["id"] },
  { part: "events", table: "events", columns: "id,name", orderBy: ["id"] },
  { part: "tags", table: "tags", columns: "id,name", orderBy: ["id"] },
  { part: "recordTags", table: "ledger_record_tags", columns: "ledger_record_id,tag_id", orderBy: ["ledger_record_id", "tag_id"] },
];

/** All of it or nothing: half a ledger would show wrong balances. */
export async function readCloudBackup(reader: CloudReader): Promise<CloudBackup | null> {
  const parts = await Promise.all(backupTables.map(async ({ part, table, columns, orderBy }) => {
    const result = await reader.rows(table, columns, orderBy);
    return result.error ? null : [part, result.data] as const;
  }));
  const read = parts.filter((part) => part !== null);
  return read.length === parts.length ? Object.fromEntries(read) as CloudBackup : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function moment(value: unknown): string {
  const time = Date.parse(text(value));
  return Number.isFinite(time) ? new Date(time).toISOString() : "";
}

function money(value: unknown, currency: string): string {
  return minorUnitsToText(BigInt(String(value)), currency);
}

function namesById(rows: CloudRow[]): Map<string, string> {
  return new Map(rows.map((row) => [text(row.id), text(row.name)]));
}

type Workspace = { accounts: LocalAccount[]; records: LocalLedgerRecord[] };

function matchAccounts(backup: CloudBackup, local: Workspace, userId: string) {
  const byCloudId = new Map(local.accounts.map((account) => [cloudAccountId(account.id, userId), account]));
  const byName = new Map(local.accounts.map((account) => [account.name, account]));
  const added: LocalAccount[] = [];
  const accountOf = new Map<string, LocalAccount>();
  for (const row of backup.accounts) {
    const id = text(row.id);
    let account = byCloudId.get(id) ?? byName.get(text(row.name));
    if (!account) {
      account = {
        id: restoredAccountId(id),
        name: text(row.name),
        currency: text(row.currency),
        accountType: text(row.account_type) || "cash",
        allowNegativeBalance: row.allow_negative_balance !== false,
        ...(row.disabled_at ? { closedAt: moment(row.disabled_at) } : {}),
      };
      if (!row.deleted_at) added.push(account);
    }
    accountOf.set(id, account);
  }
  return { added, accountOf };
}

/**
 * What the cloud has and this device does not. Entries already here are left
 * alone, whichever side is newer: what the user sees is never replaced. Entries
 * deleted here for good, but still in the cloud, stay away.
 */
export function missingFromDevice(backup: CloudBackup, local: Workspace, userId: string, removedIds: readonly string[] = []): Workspace {
  const { added, accountOf } = matchAccounts(backup, local, userId);
  const localIds = new Map(local.records.map((record) => [cloudRecordId(record.id, userId), record.id]));
  const localId = (cloudId: string) => localIds.get(cloudId) ?? cloudId;
  const removed = new Set(removedIds.map((id) => cloudRecordId(id, userId)));
  const rows = new Map(backup.records.map((row) => [text(row.id), row]));

  const categories = namesById(backup.categories);
  const events = namesById(backup.events);
  const tags = namesById(backup.tags);
  const tagsOf = new Map<string, string[]>();
  for (const link of backup.recordTags) {
    const name = tags.get(text(link.tag_id));
    if (name) tagsOf.set(text(link.ledger_record_id), [...(tagsOf.get(text(link.ledger_record_id)) ?? []), name]);
  }
  const transferOf = new Map(backup.transfers.map((row) => [text(row.ledger_record_id), row]));
  const transferOfFee = new Map(backup.transfers.map((row) => [text(row.fee_ledger_record_id), text(row.ledger_record_id)]));
  const refundLinksOf = new Map<string, CloudRow[]>();
  for (const link of backup.refundLinks) {
    const id = text(link.refund_record_id);
    refundLinksOf.set(id, [...(refundLinksOf.get(id) ?? []), link]);
  }

  const transferFields = (id: string, currency: string): Partial<LocalLedgerRecord> => {
    const transfer = transferOf.get(id);
    if (!transfer) return {};
    const destination = accountOf.get(text(transfer.destination_account_id));
    const destinationCurrency = text(transfer.destination_currency);
    const fee = rows.get(text(transfer.fee_ledger_record_id));
    const feeAccount = accountOf.get(text(fee?.account_id));
    return {
      transferAccountId: destination?.id ?? "",
      transferAccountName: destination?.name ?? "",
      transferMode: destinationCurrency === currency ? "same-currency" : "cross-currency",
      destinationAmount: money(transfer.destination_amount_minor, destinationCurrency),
      destinationCurrency,
      ...(fee && feeAccount ? {
        feeAccountId: feeAccount.id,
        feeAccountName: feeAccount.name,
        feeAmount: money(fee.amount_minor, text(fee.currency)),
        feeCurrency: text(fee.currency),
        feeCategory: categories.get(text(fee.category_id)) ?? "",
      } : {}),
    };
  };

  const refundFields = (id: string, reason: string): Partial<LocalLedgerRecord> => {
    const links = refundLinksOf.get(id) ?? [];
    const originals = links.map((link) => localId(text(link.original_record_id)));
    return {
      reason: "",
      refundReason: reason,
      refundSubtype: links[0]?.refund_subtype === "payback" ? "payback" : "refund",
      refundLinkedRecordId: originals[0] ?? "",
      refundLinkedRecordIds: originals,
      refundExcessHandling: (text(links[0]?.difference_kind) || "unclassified") as LocalLedgerRecord["refundExcessHandling"],
    };
  };

  const records = backup.records.flatMap((row): LocalLedgerRecord[] => {
    const id = text(row.id);
    const account = accountOf.get(text(row.account_id));
    if (localIds.has(id) || removed.has(id) || row.deleted_at || !account) return [];

    const kind = row.kind as LocalLedgerRecord["kind"];
    const currency = text(row.currency);
    const version = Number(row.version);
    const counterparty = text(row.merchant_text) || text(row.source);
    const itemName = text(row.item_name);
    const reason = text(row.reason);
    const feeOf = transferOfFee.get(id);
    return [{
      id,
      idempotencyKey: text(row.idempotency_key) || `record:${id}:v${version}`,
      userId,
      kind,
      status: "synced",
      recordState: row.record_state === "voided" ? "voided" : "active",
      version,
      restoredVersion: version,
      localDate: text(row.local_date),
      accountId: account.id,
      accountName: account.name,
      amount: money(row.amount_minor, currency),
      currency,
      category: categories.get(text(row.category_id)) ?? "",
      counterparty,
      counterpartyMissing: kind === "expense" && ["", missingCounterpartyLabel].includes(counterparty),
      itemName,
      itemNameMissing: kind === "expense" && ["", missingItemNameLabel].includes(itemName),
      transferAccountId: "",
      transferAccountName: "",
      transferMode: "same-currency",
      destinationAmount: "",
      destinationCurrency: "",
      feeAccountId: "",
      feeAccountName: "",
      feeAmount: "",
      feeCurrency: "",
      feeCategory: "",
      refundReason: "",
      refundSubtype: "refund",
      refundLinkedRecordId: "",
      refundLinkedRecordIds: [],
      refundExcessHandling: "unclassified",
      recurrenceChoice: "current-cycle-only",
      recurrenceAmountMode: "fixed",
      recurrenceStatus: "inactive",
      reason,
      timePrecision: row.time_precision as LocalLedgerRecord["timePrecision"],
      periodStart: text(row.period_start),
      periodEnd: text(row.period_end),
      note: text(row.note),
      tags: tagsOf.get(id) ?? [],
      event: events.get(text(row.event_id)) ?? "",
      sourceLabel: text(row.source_label),
      createdAt: moment(row.created_at),
      updatedAt: moment(row.updated_at),
      ...(kind === "transfer" ? transferFields(id, currency) : {}),
      ...(kind === "refund" ? refundFields(id, reason) : {}),
      ...(feeOf ? { linkedRecordId: localId(feeOf) } : {}),
    }];
  });

  return { accounts: added, records };
}

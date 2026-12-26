import type { LocalAccount } from "../manualLedger/accounts";
import { updateOfficialRecord, type LocalAuditEvent, type LocalLedgerRecord } from "../manualLedger/records";
import type { CloudReader } from "./contracts";
import { cloudRecordId } from "./mappers";
import { missingFromDevice, readCloudBackup } from "./restore";

/** The entry as the cloud has it, with the accounts it uses that this device does not know. */
export type CloudVersion = { record: LocalLedgerRecord; accounts: LocalAccount[] };

/** Null when it cannot be read. */
export async function readCloudVersion(
  reader: CloudReader,
  record: LocalLedgerRecord,
  workspace: { accounts: LocalAccount[]; records: LocalLedgerRecord[] },
  userId: string,
): Promise<CloudVersion | null> {
  const backup = await readCloudBackup(reader);
  if (!backup) return null;
  const others = workspace.records.filter((item) => item.id !== record.id);
  const cloudId = cloudRecordId(record.id, userId);
  const missing = missingFromDevice(backup, { accounts: workspace.accounts, records: others }, userId);
  const found = missing.records.find((item) => item.id === cloudId);
  if (!found) return null;
  const used = new Set([found.accountId, found.transferAccountId, found.feeAccountId]);
  return { record: found, accounts: missing.accounts.filter((account) => used.has(account.id)) };
}

/** Takes the cloud's content, and keeps what only this device knows of the entry. */
export function keepCloudVersion(record: LocalLedgerRecord, cloud: LocalLedgerRecord): LocalLedgerRecord {
  return {
    ...cloud,
    id: record.id,
    linkedRecordId: record.linkedRecordId ?? cloud.linkedRecordId,
    importedFromId: record.importedFromId,
    recurrenceChoice: record.recurrenceChoice,
    recurrenceAmountMode: record.recurrenceAmountMode,
    recurrenceStatus: record.recurrenceStatus,
    repeatNext: record.repeatNext,
    repeatDay: record.repeatDay,
    repeatEvery: record.repeatEvery,
    repeatOf: record.repeatOf,
    startKnownOn: record.startKnownOn,
  };
}

/** Makes this device's content the next version after the cloud's, so it is accepted there. */
export function keepDeviceVersion(
  record: LocalLedgerRecord,
  cloud: LocalLedgerRecord,
  now: string,
): { record: LocalLedgerRecord; auditEvent: LocalAuditEvent } {
  return updateOfficialRecord({ ...record, version: cloud.version, restoredVersion: cloud.version }, {}, now);
}

export type RecordDifference = {
  field: "date" | "account" | "amount" | "category" | "merchantOrSource" | "itemName" | "reason" | "note" | "tags" | "event" | "state";
  device: string;
  cloud: string;
};

type Shown = (record: LocalLedgerRecord) => string;

/** The parts of an entry the user knows it by, where the two sides differ. */
export function recordDifferences(record: LocalLedgerRecord, cloud: LocalLedgerRecord, amountOf: Shown, stateOf: Shown): RecordDifference[] {
  const parts: Array<[RecordDifference["field"], Shown]> = [
    ["state", stateOf],
    ["date", (item) => item.localDate || [item.periodStart, item.periodEnd].filter(Boolean).join(" – ")],
    ["amount", amountOf],
    ["account", (item) => [item.accountName, item.transferAccountName].filter(Boolean).join(" → ")],
    ["category", (item) => item.category],
    ["merchantOrSource", (item) => item.counterparty],
    ["itemName", (item) => item.itemName],
    ["reason", (item) => item.refundReason || item.reason],
    ["note", (item) => item.note],
    ["event", (item) => item.event ?? ""],
    ["tags", (item) => [...(item.tags ?? [])].sort((left, right) => left.localeCompare(right)).join("、")],
  ];
  return parts
    .map(([field, shown]) => ({ field, device: shown(record), cloud: shown(cloud) }))
    .filter(({ device, cloud: other }) => device !== other);
}

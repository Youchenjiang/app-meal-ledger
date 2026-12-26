import type { TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { MealEntry } from "../captureMedia/meals";
import type { TemporaryScan } from "../captureMedia/media";
import type { UploadQueueItem } from "../captureMedia/upload";
import { nextRetryAt } from "./retry";

export type CloudSyncTarget = "account" | "record" | "draft" | "meal" | "media" | "scan" | "removal";
export type CloudSyncState = "pending" | "syncing" | "retryable-error" | "failed" | "conflict" | "synced";

export type CloudSyncQueueItem = {
  id: string;
  target: CloudSyncTarget;
  targetId: string;
  actionType: string;
  idempotencyKey: string;
  requestHash: string;
  state: CloudSyncState;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string;
  createdAt: string;
  updatedAt: string;
};

function queueId(target: CloudSyncTarget, targetId: string): string {
  return `cloud-sync-${target}-${targetId}`;
}

function existing(current: CloudSyncQueueItem[], target: CloudSyncTarget, targetId: string): CloudSyncQueueItem | undefined {
  return current.find((item) => item.target === target && item.targetId === targetId);
}

function refreshExisting(
  current: CloudSyncQueueItem[],
  target: CloudSyncTarget,
  targetId: string,
  requestHash: string,
  idempotencyKey: string,
  now: string,
): CloudSyncQueueItem[] | null {
  const prior = existing(current, target, targetId);
  if (!prior) return null;
  if (prior.requestHash === requestHash && prior.idempotencyKey === idempotencyKey) return current;

  return current.map((item) => item.id === prior.id
    ? {
      ...item,
      requestHash,
      idempotencyKey,
      state: "pending",
      attempts: 0,
      nextAttemptAt: now,
      lastError: "",
      updatedAt: now,
    }
    : item);
}

export function enqueueAccountSync(
  current: CloudSyncQueueItem[],
  account: LocalAccount,
  now: string,
): CloudSyncQueueItem[] {
  const idempotencyKey = `account:${account.id}`;
  const requestHash = `account:${account.id}:${account.name}:${account.currency}:${account.accountType ?? ""}:${String(account.allowNegativeBalance ?? true)}${account.closedAt ? ":closed" : ""}`;
  const refreshed = refreshExisting(current, "account", account.id, requestHash, idempotencyKey, now);
  if (refreshed) return refreshed;
  return [...current, {
    id: queueId("account", account.id),
    target: "account",
    targetId: account.id,
    actionType: "account-reference",
    idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

export function enqueueRecordSync(
  current: CloudSyncQueueItem[],
  record: LocalLedgerRecord,
  now: string,
): CloudSyncQueueItem[] {
  const requestHash = `${record.id}:${record.version}:${record.updatedAt}`;
  const refreshed = refreshExisting(current, "record", record.id, requestHash, record.idempotencyKey, now);
  if (refreshed) return refreshed;
  if (record.status === "synced") return current;
  return [...current, {
    id: queueId("record", record.id),
    target: "record",
    targetId: record.id,
    actionType: "record-bundle",
    idempotencyKey: record.idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

/**
 * Stops sending entries the user deleted for good. One the cloud may already
 * have is taken out there too; otherwise it would come back with the backup.
 */
export function enqueueRecordRemoval(
  current: CloudSyncQueueItem[],
  records: readonly LocalLedgerRecord[],
  now: string,
  /** Signed in, an entry waiting its turn may be on its way at this moment. */
  mayBeSending = false,
): CloudSyncQueueItem[] {
  const ids = new Set(records.map((record) => record.id));
  const mayBeThere = (record: LocalLedgerRecord) => {
    const prior = existing(current, "record", record.id);
    return record.status === "synced" || record.restoredVersion !== undefined
      || (prior !== undefined && (mayBeSending || prior.attempts > 0 || record.version > 1));
  };
  return [
    ...current.filter((item) => item.target !== "record" || !ids.has(item.targetId)),
    ...records.filter(mayBeThere).map((record): CloudSyncQueueItem => ({
      id: queueId("removal", record.id),
      target: "removal",
      targetId: record.id,
      actionType: "record-removal",
      idempotencyKey: `removal:${record.id}`,
      requestHash: `removal:${record.id}`,
      state: "pending",
      attempts: 0,
      nextAttemptAt: now,
      lastError: "",
      createdAt: now,
      updatedAt: now,
    })),
  ];
}

export function enqueueDraftSync(
  current: CloudSyncQueueItem[],
  draft: TransactionDraft,
  now: string,
): CloudSyncQueueItem[] {
  const idempotencyKey = `draft:${draft.id}`;
  const requestHash = `draft:${draft.id}:${JSON.stringify(draft)}`;
  const refreshed = refreshExisting(current, "draft", draft.id, requestHash, idempotencyKey, now);
  if (refreshed) return refreshed;
  return [...current, {
    id: queueId("draft", draft.id),
    target: "draft",
    targetId: draft.id,
    actionType: "draft-create",
    idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

export function enqueueMealSync(
  current: CloudSyncQueueItem[],
  meal: MealEntry,
  now: string,
): CloudSyncQueueItem[] {
  const idempotencyKey = `meal:${meal.id}`;
  const requestHash = `meal:${meal.id}:${JSON.stringify(meal)}`;
  if (meal.status === "synced") return current;
  const refreshed = refreshExisting(current, "meal", meal.id, requestHash, idempotencyKey, now);
  if (refreshed) return refreshed;
  return [...current, {
    id: queueId("meal", meal.id),
    target: "meal",
    targetId: meal.id,
    actionType: "meal-create",
    idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

export function enqueueMediaSync(
  current: CloudSyncQueueItem[],
  media: UploadQueueItem,
  now: string,
): CloudSyncQueueItem[] {
  // Metadata must follow the object upload. A local queue item has no stable
  // remote object yet, so syncing it would create a misleading cloud record.
  if (media.status !== "uploaded" || !media.remoteMediaId || !media.objectKey) return current;
  const idempotencyKey = `media:${media.id}`;
  const requestHash = `media:${media.id}:${JSON.stringify({ name: media.name, type: media.type, size: media.size, status: media.status, kind: media.kind, remoteMediaId: media.remoteMediaId, objectKey: media.objectKey })}`;
  if (media.metadataStatus === "synced") return current;
  const refreshed = refreshExisting(current, "media", media.id, requestHash, idempotencyKey, now);
  if (refreshed) return refreshed;
  return [...current, {
    id: queueId("media", media.id),
    target: "media",
    targetId: media.id,
    actionType: "media-metadata",
    idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

export function enqueueScanSync(
  current: CloudSyncQueueItem[],
  scan: TemporaryScan,
  now: string,
): CloudSyncQueueItem[] {
  const idempotencyKey = `scan:${scan.id}`;
  const requestHash = `scan:${scan.id}:${JSON.stringify(scan)}`;
  if (scan.cloudStatus === "synced") return current;
  const refreshed = refreshExisting(current, "scan", scan.id, requestHash, idempotencyKey, now);
  if (refreshed) return refreshed;
  return [...current, {
    id: queueId("scan", scan.id),
    target: "scan",
    targetId: scan.id,
    actionType: "source-payload",
    idempotencyKey,
    requestHash,
    state: "pending",
    attempts: 0,
    nextAttemptAt: now,
    lastError: "",
    createdAt: now,
    updatedAt: now,
  }];
}

export function pendingCloudSyncItems(items: CloudSyncQueueItem[], now: string): CloudSyncQueueItem[] {
  const currentTime = new Date(now).getTime();
  return items.filter((item) => (
    (item.state === "pending" || item.state === "syncing" || item.state === "retryable-error")
    && (item.nextAttemptAt === null || new Date(item.nextAttemptAt).getTime() <= currentTime)
  ));
}

/** How long until an item is to be sent, 0 when one is due now, or null when nothing waits for a time. */
export function nextCloudSyncIn(items: CloudSyncQueueItem[], now: string): number | null {
  const waits = items
    .filter((item) => item.state === "pending" || item.state === "syncing" || item.state === "retryable-error")
    .map((item) => item.nextAttemptAt === null ? 0 : Math.max(0, Date.parse(item.nextAttemptAt) - Date.parse(now)));
  return waits.length > 0 ? Math.min(...waits) : null;
}

export function markCloudSyncing(items: CloudSyncQueueItem[], id: string, now: string): CloudSyncQueueItem[] {
  return items.map((item) => item.id === id
    ? { ...item, state: "syncing", attempts: item.attempts + 1, updatedAt: now }
    : item);
}

export function markCloudSynced(items: CloudSyncQueueItem[], id: string, now: string): CloudSyncQueueItem[] {
  return items.map((item) => item.id === id
    ? { ...item, state: "synced", nextAttemptAt: null, lastError: "", updatedAt: now }
    : item);
}

export function retryCloudSyncItem(items: CloudSyncQueueItem[], id: string, now: string): CloudSyncQueueItem[] {
  return items.map((item) => item.id === id && (item.state === "failed" || item.state === "retryable-error")
    ? { ...item, state: "pending", attempts: 0, nextAttemptAt: now, lastError: "", updatedAt: now }
    : item);
}

export function markCloudSyncFailure(
  items: CloudSyncQueueItem[],
  id: string,
  error: string,
  retryable: boolean,
  now: string,
  code?: "conflict",
): CloudSyncQueueItem[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const nextAttempt = retryable ? nextRetryAt(item.attempts, new Date(now)) : null;
    return {
      ...item,
      state: code ?? (retryable && nextAttempt ? "retryable-error" : "failed"),
      nextAttemptAt: nextAttempt,
      lastError: error,
      updatedAt: now,
    };
  });
}

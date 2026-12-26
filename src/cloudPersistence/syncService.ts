import { t } from "../i18n";
import type { ReferenceBootstrapClient } from "./bootstrap";
import { bootstrapReferences } from "./bootstrap";
import type { CloudPersistenceClient, CloudRecordBundle, CloudReferenceMap } from "./contracts";
import { cloudRecordId, mapDraft, mapLedgerRecord, mapMealEntry, mapMediaAsset, mapTemporaryScan, mapTemporaryScanMediaLink, stableCloudUuid } from "./mappers";
import { persistDraft, persistMealBundle, persistMediaAsset, persistProfile, persistRecordBundle, persistSourcePayload, type CloudPersistenceResult, type IdempotencyRequest } from "./repository";
import {
  enqueueDraftSync,
  enqueueAccountSync,
  enqueueRecordSync,
  markCloudSyncFailure,
  markCloudSynced,
  markCloudSyncing,
  enqueueMealSync,
  enqueueMediaSync,
  enqueueScanSync,
  pendingCloudSyncItems,
  type CloudSyncQueueItem,
} from "./syncQueue";
import { classifyCloudError } from "./retry";
import type { TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalAuditEvent, LocalLedgerRecord } from "../manualLedger/records";
import { refundShares } from "../manualLedger/refunds";
import type { TaxonomyAliasSeed } from "../taxonomy/defaults";
import type { MealEntry } from "../captureMedia/meals";
import type { TemporaryScan } from "../captureMedia/media";
import type { UploadQueueItem } from "../captureMedia/upload";

export type SyncLocalChangesInput = {
  client: CloudPersistenceClient;
  referenceClient: ReferenceBootstrapClient;
  userId: string;
  accounts: LocalAccount[];
  categories: string[];
  aliases: TaxonomyAliasSeed[];
  merchants: string[];
  tags: string[];
  events: string[];
  auditEvents: import("../manualLedger/records").LocalAuditEvent[];
  records: LocalLedgerRecord[];
  drafts: TransactionDraft[];
  meals: MealEntry[];
  media: UploadQueueItem[];
  scans: TemporaryScan[];
  queue: CloudSyncQueueItem[];
  now: string;
};

export type SyncLocalChangesResult = {
  records: LocalLedgerRecord[];
  meals: MealEntry[];
  media: UploadQueueItem[];
  scans: TemporaryScan[];
  queue: CloudSyncQueueItem[];
};

// The cloud checks what a record points at when it arrives: a transfer needs
// its fee there first, and a refund the expense it gives back.
function syncRank(record: LocalLedgerRecord | undefined): number {
  if (record?.linkedRecordId) return 0;
  return record?.kind === "refund" ? 2 : 1;
}

function orderPendingSyncItems(items: CloudSyncQueueItem[], records: LocalLedgerRecord[]): CloudSyncQueueItem[] {
  const recordById = new Map(records.map((record) => [record.id, record]));
  return [...items].sort((left, right) => {
    const leftRecord = left.target === "record" ? recordById.get(left.targetId) : undefined;
    const rightRecord = right.target === "record" ? recordById.get(right.targetId) : undefined;
    return syncRank(leftRecord) - syncRank(rightRecord);
  });
}

type SyncContext = { input: SyncLocalChangesInput; references: CloudReferenceMap };

function normalizedName(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function accountsForBootstrap(accounts: LocalAccount[], records: LocalLedgerRecord[]): LocalAccount[] {
  const result = [...accounts];
  const names = new Set(result.map((account) => normalizedName(account.name)));

  const addRecordAccount = (id: string, name: string, currency?: string | null) => {
    const trimmedName = name.trim();
    const normalized = normalizedName(trimmedName);
    if (!trimmedName || names.has(normalized)) return;
    result.push({ id: id || `sync-account:${normalized}`, name: trimmedName, currency: currency?.trim() || "TWD" });
    names.add(normalized);
  };

  for (const record of records) {
    addRecordAccount(record.accountId, record.accountName, record.currency);
    if (record.kind === "transfer") {
      addRecordAccount(record.transferAccountId, record.transferAccountName, record.destinationCurrency || record.currency);
    }
    if (record.feeAccountName) {
      addRecordAccount(record.feeAccountId, record.feeAccountName, record.feeCurrency || record.currency);
    }
  }

  return result;
}

function rebindAccountReferences(
  references: CloudReferenceMap,
  accounts: LocalAccount[],
  records: LocalLedgerRecord[],
): CloudReferenceMap {
  const idsByName = new Map<string, string>();
  for (const account of accounts) {
    const cloudId = references.accountIds[account.id];
    if (cloudId) idsByName.set(normalizedName(account.name), cloudId);
  }

  const accountIds = { ...references.accountIds };
  for (const record of records) {
    const sourceId = idsByName.get(normalizedName(record.accountName));
    if (sourceId) accountIds[record.accountId] = sourceId;

    if (record.kind === "transfer") {
      const destinationId = idsByName.get(normalizedName(record.transferAccountName));
      if (destinationId) accountIds[record.transferAccountId] = destinationId;
    }
  }

  return { ...references, accountIds };
}


function markMediaSynced(media: UploadQueueItem[], id: string): UploadQueueItem[] {
  return media.map((candidate) => candidate.id === id ? { ...candidate, metadataStatus: "synced" as const } : candidate);
}

function markScansSynced(scans: TemporaryScan[], id: string): TemporaryScan[] {
  return scans.map((candidate) => candidate.id === id ? { ...candidate, cloudStatus: "synced" as const } : candidate);
}

// The app syncs again when one of its lists changes, so a list without a change
// has to stay the same list, or syncing would never rest.
function mapChanged<T>(items: T[], change: (item: T) => T): T[] {
  const next = items.map(change);
  return next.every((item, index) => item === items[index]) ? items : next;
}

export function mergeSyncedScans(current: TemporaryScan[], synced: TemporaryScan[]): TemporaryScan[] {
  const syncedById = new Map(synced.map((scan) => [scan.id, scan]));

  return mapChanged(current, (scan) => {
    const syncedScan = syncedById.get(scan.id);
    if (syncedScan?.state !== scan.state || syncedScan.cloudStatus === scan.cloudStatus) return scan;
    return { ...scan, cloudStatus: syncedScan.cloudStatus };
  });
}

export function mergeSyncedItems<T extends { id: string }>(current: T[], synced: T[]): T[] {
  const syncedById = new Map(synced.map((item) => [item.id, item]));
  return mapChanged(current, (item) => syncedById.get(item.id) ?? item);
}

// A sync takes a while, and an entry saved, edited or deleted meanwhile is newer
// than what it hands back. Only the word that an entry arrived is taken over.
export function mergeSyncedRecords(current: LocalLedgerRecord[], synced: LocalLedgerRecord[]): LocalLedgerRecord[] {
  const syncedById = new Map(synced.map((record) => [record.id, record]));
  return mapChanged(current, (record) => {
    const sent = syncedById.get(record.id);
    if (sent?.status !== "synced" || record.status === "synced") return record;
    return sent.version === record.version && sent.updatedAt === record.updatedAt ? { ...record, status: "synced" } : record;
  });
}

// Queue-specific merge: items the engine dropped mid-flight (present in the
// snapshot but absent from the result) are removed from the live queue, while
// items enqueued after the snapshot was taken are kept.
export function mergeSyncedQueue(
  current: CloudSyncQueueItem[],
  synced: CloudSyncQueueItem[],
  snapshot: CloudSyncQueueItem[],
): CloudSyncQueueItem[] {
  const syncedById = new Map(synced.map((item) => [item.id, item]));
  const snapshotIds = new Set(snapshot.map((item) => item.id));
  const merged = mapChanged(current, (item) => {
    const result = syncedById.get(item.id);
    return result && result.requestHash === item.requestHash ? result : item;
  });
  const isGone = (item: CloudSyncQueueItem) => snapshotIds.has(item.id) && !syncedById.has(item.id);
  return merged.some(isGone) ? merged.filter((item) => !isGone(item)) : merged;
}

function markMealsSynced(meals: MealEntry[], id: string): MealEntry[] {
  return meals.map((candidate) => candidate.id === id ? { ...candidate, status: "synced" as const } : candidate);
}

function hasUploadedMedia(media: UploadQueueItem[], mediaIds: string[]): boolean {
  return mediaIds.every((mediaId) => {
    const item = media.find((candidate) => candidate.id === mediaId);
    return Boolean(item?.status === "uploaded" && item.remoteMediaId && item.objectKey);
  });
}

function markRecordsSynced(records: LocalLedgerRecord[], id: string): LocalLedgerRecord[] {
  return records.map((candidate) => candidate.id === id ? { ...candidate, status: "synced" as const } : candidate);
}

function applyPersistenceResult(
  queue: CloudSyncQueueItem[],
  item: CloudSyncQueueItem,
  result: CloudPersistenceResult,
  now: string,
): CloudSyncQueueItem[] {
  if (result.ok) return markCloudSynced(queue, item.id, now);
  return markCloudSyncFailure(queue, item.id, result.failure.message, result.failure.retryable, now, result.failure.code === "conflict" ? "conflict" : undefined);
}

function applyItemFailure(state: SyncLocalChangesResult, item: CloudSyncQueueItem, message: string, now: string, retryable = false): SyncLocalChangesResult {
  return { ...state, queue: markCloudSyncFailure(state.queue, item.id, message, retryable, now) };
}

// The local entity behind a queue item is gone (deleted or discarded), so there
// is nothing left to sync. Drop the item instead of failing forever; the app
// merge (mergeSyncedQueue) removes it from the persisted queue.
function dropQueueItem(state: SyncLocalChangesResult, item: CloudSyncQueueItem): SyncLocalChangesResult {
  return { ...state, queue: state.queue.filter((candidate) => candidate.id !== item.id) };
}

// Its photo is not in the cloud yet, which is no failed try. It is looked at
// again in a minute rather than at once, or syncing would never rest.
function waitForPhoto(state: SyncLocalChangesResult, item: CloudSyncQueueItem, now: string): SyncLocalChangesResult {
  const waiting: CloudSyncQueueItem = { ...item, state: "pending", nextAttemptAt: new Date(Date.parse(now) + 60_000).toISOString() };
  return { ...state, queue: state.queue.map((candidate) => candidate.id === item.id ? waiting : candidate) };
}

async function syncDraftItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { input } = context;
  const draft = input.drafts.find((candidate) => candidate.id === item.targetId);
  if (!draft) return dropQueueItem(state, item);
  const result = await persistDraft(input.client, mapDraft(draft, input.userId));
  return { ...state, queue: applyPersistenceResult(state.queue, item, result, input.now) };
}

function syncAccountItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): SyncLocalChangesResult {
  const { input, references } = context;
  const account = input.accounts.find((candidate) => candidate.id === item.targetId);
  if (!account) return dropQueueItem(state, item);
  if (!references.accountIds[account.id]) return applyItemFailure(state, item, t("cloud.accountRefMissing"), input.now);
  return { ...state, queue: markCloudSynced(state.queue, item.id, input.now) };
}

async function syncMediaItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { input } = context;
  const media = input.media.find((candidate) => candidate.id === item.targetId);
  if (!media) return dropQueueItem(state, item);
  const result = await persistMediaAsset(input.client, mapMediaAsset(media, input.userId, input.now));
  const nextMedia = result.ok ? markMediaSynced(state.media, media.id) : state.media;
  return { ...state, media: nextMedia, queue: applyPersistenceResult(state.queue, item, result, input.now) };
}

async function syncScanItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { input } = context;
  const scan = input.scans.find((candidate) => candidate.id === item.targetId);
  if (!scan) return dropQueueItem(state, item);
  const media = input.media.find((candidate) => candidate.id === scan.id);
  if (media && !hasUploadedMedia(input.media, [scan.id])) return waitForPhoto(state, item, input.now);
  const mediaLink = media
    ? [mapTemporaryScanMediaLink(scan, input.userId, media.remoteMediaId ?? stableCloudUuid(`media:${input.userId}:${scan.id}`))]
    : [];
  const result = await persistSourcePayload(input.client, mapTemporaryScan(scan, input.userId), mediaLink);
  const nextScans = result.ok ? markScansSynced(state.scans, scan.id) : state.scans;
  return { ...state, scans: nextScans, queue: applyPersistenceResult(state.queue, item, result, input.now) };
}

async function syncMealItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { input, references } = context;
  const meal = input.meals.find((candidate) => candidate.id === item.targetId);
  if (!meal) return dropQueueItem(state, item);
  if (!hasUploadedMedia(input.media, meal.mediaAssetIds)) return waitForPhoto(state, item, input.now);
  const mediaIds = Object.fromEntries(input.media.map((media) => [
    media.id,
    media.remoteMediaId ?? stableCloudUuid(`media:${input.userId}:${media.id}`),
  ]));
  const mappedMeal = mapMealEntry(meal, input.userId, { ...references, mediaIds });
  if (!mappedMeal.ok) return applyItemFailure(state, item, mappedMeal.issues.map((entry) => entry.message).join(" "), input.now);
  const result = await persistMealBundle(input.client, mappedMeal.value);
  const nextMeals = result.ok ? markMealsSynced(state.meals, meal.id) : state.meals;
  return { ...state, meals: nextMeals, queue: applyPersistenceResult(state.queue, item, result, input.now) };
}

// The hash of a write ends in its version and the time of the edit on the
// device that made it; the cloud's own times say when it arrived instead.
function wasWrittenHere(requestHash: string, version: number, record: LocalLedgerRecord, auditEvents: LocalAuditEvent[]): boolean {
  const times = [record.createdAt, record.updatedAt, ...auditEvents.filter((event) => event.targetId === record.id).map((event) => event.createdAt)];
  return times.some((time) => requestHash.endsWith(`:${version}:${time}`));
}

function conflictResult(): CloudPersistenceResult {
  return { ok: false, failure: { code: "conflict", message: t("status.conflictReview"), retryable: false, table: "ledger_records" } };
}

// The cloud takes one version at a time, so the versions of an entry edited
// more than once since it was last sent go one after another, each with the
// content the entry has now. That holds only while the version in the cloud is
// one this device wrote or brought back; anything else there came from another
// device and is left for the user.
async function persistRecord(
  record: LocalLedgerRecord,
  request: IdempotencyRequest,
  bundle: CloudRecordBundle,
  input: SyncLocalChangesInput,
): Promise<CloudPersistenceResult> {
  if (record.version === 1) return persistRecordBundle(input.client, request, bundle);

  const cloud = await input.client.from("ledger_records").select("version, idempotency_key").eq("id", bundle.ledgerRecord.id).maybeSingle();
  if (cloud.error) return { ok: false, failure: classifyCloudError(cloud.error, "ledger_records") };
  // An entry the cloud has never seen can start at any version.
  if (!cloud.data) return persistRecordBundle(input.client, request, bundle);

  const version = Number(cloud.data.version);
  if (version !== record.restoredVersion) {
    const write = await input.client.from("idempotency_keys").select("request_hash").eq("user_id", request.userId).eq("idempotency_key", cloud.data.idempotency_key).maybeSingle();
    if (write.error) return { ok: false, failure: classifyCloudError(write.error, "idempotency_keys") };
    if (!wasWrittenHere(String(write.data?.request_hash), version, record, input.auditEvents)) return conflictResult();
  }

  for (let step = version + 1; step < record.version; step += 1) {
    const key = `record:${record.id}:v${step}`;
    const sent = await persistRecordBundle(
      input.client,
      { ...request, idempotencyKey: key, requestHash: `${record.id}:${step}:${record.updatedAt}` },
      { ...bundle, ledgerRecord: { ...bundle.ledgerRecord, version: step, idempotency_key: key } },
    );
    if (!sent.ok) return sent;
  }
  return persistRecordBundle(input.client, request, bundle);
}

async function syncRecordItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { input, references } = context;
  const record = input.records.find((candidate) => candidate.id === item.targetId);
  if (!record) return dropQueueItem(state, item);
  const feeRecord = record.kind === "transfer"
    ? input.records.find((candidate) => candidate.kind === "expense" && candidate.linkedRecordId === record.id)
    : undefined;
  const mapped = mapLedgerRecord(record, input.userId, { ...references, refundAllocations: { [record.id]: refundShares(record, input.records) } }, "Asia/Taipei", input.auditEvents, feeRecord?.id);
  if (!mapped.ok) return applyItemFailure(state, item, mapped.issues.map((entry) => entry.message).join(" "), input.now);
  const request: IdempotencyRequest = {
    userId: input.userId,
    actionType: item.actionType,
    idempotencyKey: item.idempotencyKey,
    requestHash: item.requestHash,
    expiresAt: new Date(new Date(input.now).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(),
  };
  const result = await persistRecord(record, request, mapped.value, input);
  const nextRecords = result.ok ? markRecordsSynced(state.records, record.id) : state.records;
  return { ...state, records: nextRecords, queue: applyPersistenceResult(state.queue, item, result, input.now) };
}

// The link of a refund goes first, because the cloud keeps an entry while a
// refund points at it. The refund itself stays, as it does on the device.
async function syncRemovalItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  const { client, userId, now } = context.input;
  const cloudId = cloudRecordId(item.targetId, userId);
  for (const [table, column] of [["refund_links", "original_record_id"], ["ledger_records", "id"]] as const) {
    const result = await client.from(table).remove(column, cloudId);
    if (result.error) return { ...state, queue: applyPersistenceResult(state.queue, item, { ok: false, failure: classifyCloudError(result.error, table) }, now) };
  }
  return dropQueueItem(state, item);
}

async function syncItem(item: CloudSyncQueueItem, context: SyncContext, state: SyncLocalChangesResult): Promise<SyncLocalChangesResult> {
  if (item.target === "account") return syncAccountItem(item, context, state);
  if (item.target === "draft") return await syncDraftItem(item, context, state);
  if (item.target === "media") return await syncMediaItem(item, context, state);
  if (item.target === "scan") return await syncScanItem(item, context, state);
  if (item.target === "meal") return await syncMealItem(item, context, state);
  if (item.target === "removal") return await syncRemovalItem(item, context, state);
  return await syncRecordItem(item, context, state);
}

export async function syncLocalChanges(input: SyncLocalChangesInput): Promise<SyncLocalChangesResult> {
  const pending = orderPendingSyncItems(pendingCloudSyncItems(input.queue, input.now), input.records);
  let state: SyncLocalChangesResult = { records: input.records, meals: input.meals, media: input.media, scans: input.scans, queue: input.queue };
  if (pending.length === 0) return state;

  const syncAccounts = accountsForBootstrap(input.accounts, input.records);

  const profileResult = await persistProfile(input.client, {
    user_id: input.userId,
    default_currency: syncAccounts[0]?.currency.toUpperCase() ?? "TWD",
    default_timezone: "Asia/Taipei",
  });
  if (!profileResult.ok) {
    return {
      ...state,
      queue: pending.reduce(
        (current, item) => markCloudSyncFailure(current, item.id, profileResult.failure.message, profileResult.failure.retryable, input.now),
        state.queue,
      ),
    };
  }

  const bootstrap = await bootstrapReferences(input.referenceClient, {
    userId: input.userId,
    accounts: syncAccounts,
    changedAccountIds: new Set(pending.filter((item) => item.target === "account").map((item) => item.targetId)),
    categories: input.categories,
    aliases: input.aliases,
    merchants: input.merchants,
    tags: input.tags,
    events: input.events,
  });
  if (!bootstrap.ok) {
    state = {
      ...state,
      queue: pending.reduce((current, item) => markCloudSyncFailure(current, item.id, bootstrap.message, true, input.now), state.queue),
    };
    return state;
  }

  const references = rebindAccountReferences(bootstrap.references, syncAccounts, input.records);
  const context: SyncContext = { input, references };
  for (const item of pending) {
    state = { ...state, queue: markCloudSyncing(state.queue, item.id, input.now) };
    state = await syncItem(item, context, state);
  }
  return state;
}

export function enqueueLocalChanges({
  queue,
  accounts,
  records,
  drafts,
  meals,
  media,
  scans,
  now,
}: Readonly<{
  queue: CloudSyncQueueItem[];
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  drafts: TransactionDraft[];
  meals: MealEntry[];
  media: UploadQueueItem[];
  scans: TemporaryScan[];
  now: string;
}>): CloudSyncQueueItem[] {
  let next = queue;
  for (const account of accounts) next = enqueueAccountSync(next, account, now);
  for (const item of media) {
    next = enqueueMediaSync(next, item, now);
  }
  const orderedRecords = [...records].sort((left, right) => syncRank(left) - syncRank(right));
  for (const record of orderedRecords) next = enqueueRecordSync(next, record, now);
  for (const draft of drafts) next = enqueueDraftSync(next, draft, now);
  for (const scan of scans) next = enqueueScanSync(next, scan, now);
  for (const meal of meals) next = enqueueMealSync(next, meal, now);
  return next;
}

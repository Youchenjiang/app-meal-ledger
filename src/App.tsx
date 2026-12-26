import type { Fix } from "./ai/command";
import { CategoryOptions } from "./manualLedger/CategoryOptions";
import { UsualCategories, usualCategories } from "./manualLedger/usualCategories";
import { guessCategory } from "./ai/localParse";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ComponentProps, Dispatch, FormEvent, ReactNode, SetStateAction } from "react";
import {
  AlertCircle,
  ArrowDownUp,
  Banknote,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  Home,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  ReceiptText,
  Settings,
  Sparkles,
  Upload,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { isLocalDevelopmentMode, isSupabaseConfigured, supabase } from "./lib/supabase";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { alreadyRegisteredMessage, type LinkedIdentity, type OAuthProvider } from "./auth/authActions";
import googleG from "./assets/google-g.svg";
import facebookF from "./assets/facebook-f.svg";
import type { AppLocation, AppRoute, AuthState, NavItem } from "./types";
import { canAutoRecordNextCycle, createTransactionDraft, draftKinds, monthToPeriodRange, normalizeDraftForm, withBlankNames, type DraftForm, type RecurrenceAmountMode, type RecurrenceChoice, type RepeatEvery, type TransactionDraft } from "./appShell/drafts";
import { RepeatEveryOptions } from "./manualLedger/RepeatEveryOptions";
import { applyResolvedTheme, readStoredTheme, resolveTheme, writeStoredTheme, type ThemeMode } from "./appShell/theme";
import { t } from "./i18n";
import { useI18n } from "./i18n/react";
import { accountsToOffer, createLocalAccount, type LocalAccount } from "./manualLedger/accounts";
import { readDeleteAction, writeDeleteAction, type DeleteAction } from "./manualLedger/deletePolicy";
import { belowZeroReason, negativeBalanceRejectionReason, readNegativeBalancePolicy, writeNegativeBalancePolicy, type NegativeBalancePolicy } from "./manualLedger/negativeBalance";
import { calculateAccountBalances, formatAccountBalance } from "./manualLedger/balances";
import { balanceMeaning } from "./manualLedger/balanceMeaning";
import { calculateAccountReports, type AccountReport } from "./manualLedger/reports";
import { ledgerDateKey } from "./manualLedger/ledgerGroups";
import { currencyMark, currencyPrecision, formatAmountString, isNonZeroMoney, isPositiveMoney } from "./manualLedger/money";
import { RefundPicker } from "./manualLedger/RefundPicker";
import { draftAsTransfer, otherSides, sameRepeat } from "./manualLedger/asTransfer";
import { leftToRefund } from "./manualLedger/refunds";
import { keepStorage } from "./pwa/install";
import { FlowSummary, LedgerRecordList, VoidedRecords } from "./manualLedger/LedgerRecordList";
import { SelectionBar, takesCategory } from "./manualLedger/SelectionBar";
import { appendIdempotentRecords, convertUnresolvedExpense, createOfficialRecordBundle, refundedIds, restoreOfficialRecord, updateOfficialRecord, voidOfficialRecord, type EditableRecordFields, type LocalAuditEvent, type LocalLedgerRecord, type UnresolvedExpenseConversion } from "./manualLedger/records";
import { isOpeningBalance, kindLabel, recordDisplayName, recordMerchant, recordTitle } from "./manualLedger/recordDisplay";
import { AccountEditor } from "./manualLedger/AccountEditor";
import { isAccountUnused, recordsOfAccount, renameAccountInDrafts, renameAccountInRecords, type AccountPatch } from "./manualLedger/accountEdits";
import { readPendingSteps, renamePendingAccount } from "./ai/pendingCapture";
import { CategoryTile } from "./taxonomy/CategoryTile";
import { BalanceCheck, type BalanceFix } from "./overview/BalanceCheck";
import { searchRecords } from "./manualLedger/search";
import { canRepeat, draftAgain, firstRepeatDate, isRepeating, nextRepeatDate, returnRepeat, withRepeatDate } from "./manualLedger/repeats";
import { useRepeats, type Repeats } from "./manualLedger/useRepeats";
import { suggestFromHistory, type HistorySuggestion } from "./manualLedger/historySuggestions";
import { RepeatList, RepeatsDue } from "./overview/MonthlyRepeats";
import { BackupReminder } from "./overview/BackupReminder";
import { SpendingOverview } from "./overview/SpendingOverview";
import { friendlyDate, friendlyMonth, localToday } from "./appShell/dates";
import { readList, writeList } from "./appShell/listStorage";
import { usePersisted } from "./appShell/usePersisted";
import { PrivacyPage } from "./appShell/PrivacyPage";
import { ConfirmActionButton } from "./appShell/ConfirmActionButton";
import { googleAddress, MailOffer } from "./gmail/MailOffer";
import { StatementImport, type StatementImportProps } from "./statements/StatementImport";
import type { EarlierStart } from "./manualLedger/accountStart";
import { ImportExportPanel, type ImportEntry } from "./importExport/ImportExportPanel";
import { toImportedTransactionDraft } from "./importExport/recordDraft";
import { repeatFromRow } from "./importExport/repeatFields";
import { createInitialFundingDraft } from "./onboarding/initialFunding";
import { applyDefaultTaxonomy, type TaxonomyAliasSeed } from "./taxonomy/defaults";
import { captureIntents, type CaptureIntent } from "./captureMedia/intents";
import { AttachmentCapturePanel, MealCapturePanel, ReferencePhoto, ScanCapturePanel } from "./captureMedia/MediaPanels";
import { deletePhotos, loadPhotos, storePhotos } from "./captureMedia/mediaStore";
import { createMealEntry, type MealEntry } from "./captureMedia/meals";
import { createTemporaryScan, discardTemporaryScan, expireTemporaryScans, type TemporaryScan } from "./captureMedia/media";
import { queueUploadFiles, uploadMediaFile, validateMediaBatch, type SignedUploadClient, type UploadQueueItem } from "./captureMedia/upload";
import { RestoreFromCloud } from "./cloudPersistence/RestoreFromCloud";
import { ConflictChoice } from "./cloudPersistence/ConflictChoice";
import { keepCloudVersion, keepDeviceVersion, readCloudVersion, type CloudVersion } from "./cloudPersistence/conflicts";
import { useCloudRestore, type CloudRestore } from "./cloudPersistence/useCloudRestore";
import { createSupabasePersistenceClient, createSupabaseReader, createSupabaseReferenceBootstrapClient, type RawSupabaseClient } from "./cloudPersistence/supabaseClient";
import { enqueueRecordRemoval, enqueueRecordSync, nextCloudSyncIn, retryCloudSyncItem, type CloudSyncQueueItem } from "./cloudPersistence/syncQueue";
import { enqueueLocalChanges, mergeSyncedItems, mergeSyncedQueue, mergeSyncedRecords, mergeSyncedScans, syncLocalChanges } from "./cloudPersistence/syncService";
import { rebindLocalWorkspace } from "./cloudPersistence/workspaceHandoff";
import { BudgetNote } from "./overview/BudgetNote";
import { AiLedgerPanel, AiModeSwitch } from "./ai/AiLedgerPanel";
import { captureHistory, defaultCaptureAccount, usualEntries } from "./ai/captureDefaults";
import { readAiEntityPolicy, writeAiEntityPolicy, type AiEntityPolicy, type AiEntityPolicyOption } from "./ai/entityPolicy";
import { buildPrefillForm, type NewEntityCarrier } from "./ai/parse";

const navItems: NavItem[] = [
  { route: "overview", labelKey: "nav.overview", path: "/", icon: Home },
  { route: "ledger", labelKey: "nav.ledger", path: "/ledger", icon: Banknote },
  { route: "capture", labelKey: "nav.capture", path: "/capture", icon: Plus },
  { route: "zone", labelKey: "nav.zone", path: "/zone", icon: LayoutGrid },
  { route: "settings", labelKey: "nav.settings", path: "/settings", icon: Settings },
];

type RouteDefinition = {
  segments: string[];
  route: Exclude<AppRoute, "not-found">;
};

type QuickAccountField = "account" | "transferAccount" | "feeAccount";

const routeDefinitions: RouteDefinition[] = [
  { segments: [], route: "overview" },
  { segments: ["overview"], route: "overview" },
  { segments: ["ledger"], route: "ledger" },
  { segments: ["ledger", "draft", ":draftId"], route: "ledger" },
  { segments: ["capture"], route: "capture" },
  { segments: ["zone"], route: "zone" },
  { segments: ["settings"], route: "settings" },
  { segments: ["settings", "localization"], route: "settings" },
  // /account stays reachable as the password-reset redirect target; it renders
  // the settings page with the 登入 section open (see the settings spec).
  { segments: ["account"], route: "settings" },
];

function navItemFor(route: AppRoute): NavItem {
  return navItems.find((item) => item.route === route) ?? navItems[0];
}

function localDateTime(): string {
  return `${localToday()}T12:00`;
}

function countLabel(count: number, label: string): string {
  return `${count} ${label}`;
}

function timePrecisionLabel(precision: DraftForm["timePrecision"]): string {
  if (precision === "day") return t("common.day");
  if (precision === "month") return t("common.month");
  return t("common.period");
}

/** What the chosen expenses can still give back in one currency. */
function refundableAmount(expenses: LocalLedgerRecord[], currency: string, records: LocalLedgerRecord[]): number {
  return expenses.filter((expense) => expense.currency === currency).reduce((total, expense) => total + leftToRefund(expense, records), 0);
}

/** The refund form for one expense, filled in with everything the expense already says. */
function refundDraftFor(expense: LocalLedgerRecord, records: LocalLedgerRecord[]): TransactionDraft {
  const left = leftToRefund(expense, records);
  return {
    ...createEmptyDraftForm(),
    id: `refund-${crypto.randomUUID()}`,
    kind: "refund",
    account: expense.accountName,
    amount: left > 0 ? String(left) : "",
    currency: expense.currency,
    category: expense.category,
    counterparty: recordMerchant(expense) || recordTitle(expense),
    refundLinkedRecordId: expense.id,
    refundLinkedRecordIds: [expense.id],
  };
}

function selectedRefundIdsFor(form: DraftForm): string[] {
  if (form.refundLinkedRecordIds?.length) return form.refundLinkedRecordIds;
  return form.refundLinkedRecordId ? [form.refundLinkedRecordId] : [];
}

let draftSequence = 0;

const draftsStorageKey = "mealledger.app-shell.drafts";
const accountsStorageKey = "mealledger.manual-ledger.accounts";
const recordsStorageKey = "mealledger.manual-ledger.records";
const auditEventsStorageKey = "mealledger.manual-ledger.audit-events";
const categoriesStorageKey = "mealledger.manual-ledger.custom-categories";
const sourcesStorageKey = "mealledger.manual-ledger.custom-sources";
const onboardingStorageKey = "mealledger.onboarding.completed";
const tagsStorageKey = "mealledger.taxonomy.tags";
const aliasesStorageKey = "mealledger.taxonomy.aliases";
const mealsStorageKey = "mealledger.capture.meals";
const scansStorageKey = "mealledger.capture.temporary-scans";
const uploadQueueStorageKey = "mealledger.capture.upload-queue";
const cloudSyncQueueStorageKey = "mealledger.cloud-sync.queue";
const localDataOwnerStorageKey = "mealledger.local-data-owner";

function draftId(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  draftSequence += 1;
  return `draft-${Date.now()}-${draftSequence}`;
}

function writeJson(key: string, value: unknown): void {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function readStoredRecords(): LocalLedgerRecord[] {
  return readList(recordsStorageKey);
}

function readStoredAccounts(): LocalAccount[] {
  try {
    const stored = window.localStorage.getItem(accountsStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? (parsed as LocalAccount[]) : [];
  } catch {
    return [];
  }
}

function readOnboardingCompleted(): boolean {
  try {
    return window.localStorage.getItem(onboardingStorageKey) === "true";
  } catch {
    return false;
  }
}

function readStoredLabels(key: string): string[] {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredAliases(): TaxonomyAliasSeed[] {
  try {
    const stored = window.localStorage.getItem(aliasesStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      && parsed.every((item) => item && typeof item === "object" && "alias" in item && "canonical" in item)
      ? parsed as TaxonomyAliasSeed[]
      : [];
  } catch {
    return [];
  }
}

function readStoredMeals(): MealEntry[] {
  try {
    const stored = window.localStorage.getItem(mealsStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed as MealEntry[] : [];
  } catch {
    return [];
  }
}

function readStoredScans(): TemporaryScan[] {
  try {
    const stored = window.localStorage.getItem(scansStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed as TemporaryScan[] : [];
  } catch {
    return [];
  }
}

function readStoredUploadQueue(): UploadQueueItem[] {
  try {
    const stored = window.localStorage.getItem(uploadQueueStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return (parsed as UploadQueueItem[])
      // Legacy smoke runs stored only file metadata, with no byte status at all.
      // There is nothing to bring back for those, so drop them on read.
      .filter((item) => item.status === "uploaded" || item.remoteMediaId || item.objectKey || item.bytesStatus !== undefined)
      .map((item) => ({
        ...item,
        // The bytes live in the photo store, not here. An entry counts as
        // metadata-only until its photo has been read back.
        bytesStatus: item.status === "uploaded" ? "available" : "metadata-only",
      }));
  } catch {
    return [];
  }
}

function readStoredCloudSyncQueue(): CloudSyncQueueItem[] {
  return readList(cloudSyncQueueStorageKey);
}

function readLocalDataOwner(): string {
  try {
    return window.localStorage.getItem(localDataOwnerStorageKey) ?? "";
  } catch {
    return "";
  }
}

function readStoredCategories(): string[] {
  try {
    const stored = window.localStorage.getItem(categoriesStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed as string[] : [];
  } catch {
    return [];
  }
}

function readStoredSources(): string[] {
  try {
    const stored = window.localStorage.getItem(sourcesStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed as string[] : [];
  } catch {
    return [];
  }
}

function readStoredAuditEvents(): LocalAuditEvent[] {
  return readList(auditEventsStorageKey);
}

const expenseCategories = [
  "日用",
  "電子",
  "清潔",
  "交通",
  "早餐",
  "午餐",
  "晚餐",
  "飲料",
  "居家",
  "服飾",
  "學習",
  "醫藥",
  "文具",
  "娛樂",
  "登山",
  "禮物",
  "AI",
  "手續費",
  // The safety net for an entry whose category nobody can tell. Without it a
  // spoken expense had to be rejected or filed under something wrong.
  "其他",
];

const incomeCategories = ["零用錢", "薪資", "利息", "禮物", "報銷", "獎勵", "其他收入"];

/** The user's own categories, with the ones that came in on records from elsewhere, so they can be chosen here too. */
function withCategoriesOf(records: readonly LocalLedgerRecord[], own: string[]): string[] {
  const known = new Set([...expenseCategories, ...incomeCategories, ...own].map((name) => name.toLocaleLowerCase()));
  const added = [...new Set(records.map((record) => record.category.trim()))].filter((name) => name && !known.has(name.toLocaleLowerCase()));
  return added.length > 0 ? [...own, ...added] : own;
}

function createEmptyDraftForm(): DraftForm {
  return {
    date: localToday(), account: "", kind: "expense", category: "", counterparty: "", counterpartyMissing: false,
    itemName: "", itemNameMissing: false, transferAccount: "", transferMode: "same-currency", amount: "", currency: "TWD",
    destinationAmount: "", destinationCurrency: "JPY", feeEnabled: false, feeAccount: "", feeAmount: "", feeCurrency: "TWD",
    feeCategory: "", refundReason: "", refundSubtype: "refund", refundLinkedRecordId: "", refundLinkedRecordIds: [], refundExcessHandling: "unclassified",
    recurrenceChoice: "current-cycle-only", recurrenceAmountMode: "fixed", reason: "", timePrecision: "day", periodStart: "",
    periodEnd: "", note: "",
  };
}

// A transfer has no counterparty, so it is named by what it is and the two
// accounts stay in the secondary line the card already renders ("… · 轉到 X").
function draftDisplayName(draft: TransactionDraft): string {
  return draft.kind === "transfer" ? kindLabel(draft.kind) : draft.counterparty;
}

// The row shows a compact MM/DD in its own narrow cell; the meta line keeps
// the filterable dimensions (account · category) visible instead of spending
// its space on a full date.
// When an entry comes back, or would if it started to: from the day in the form,
// which may not be saved yet.
function nextRepeatText(record: LocalLedgerRecord, localDate: string): string {
  if (!localDate) return "";
  const today = localToday();
  const next = isRepeating(record)
    ? nextRepeatDate(withRepeatDate({ ...record, localDate }, record, today), today)
    : firstRepeatDate(localDate, today, undefined, record.repeatEvery);
  return t("repeat.next", { date: friendlyDate(next, today) });
}

function syncTargetLabel(target: CloudSyncQueueItem["target"]): string {
  switch (target) {
    case "account":
      return t("field.account");
    case "record":
      return t("status.syncTargetRecord");
    case "draft":
      return t("status.syncTargetDraft");
    case "meal":
      return t("status.syncTargetMeal");
    case "media":
      return t("status.syncTargetMedia");
    case "removal":
      return t("status.syncTargetRemoval");
    default:
      return t("status.syncTargetScan");
  }
}

function formatAmountStep(step: number): string {
  if (step === 1000) {
    return t("status.amountStepK");
  }
  if (step === -1000) {
    return t("status.amountStepMinusK");
  }
  return step > 0 ? t("status.amountStepPlus", { step }) : t("status.amountStepMinus", { step: Math.abs(step) });
}

function draftCountLabel(draftCount: number): string {
  if (draftCount === 0) {
    return t("draft.noPending");
  }

  return t("draft.pendingCount", { count: draftCount });
}

function draftReviewCopy(draftCount: number): string {
  if (draftCount === 0) {
    return t("draft.reviewEmptyDetail");
  }

  return t("draft.reviewDetail", { count: draftCount });
}

function counterpartyLabelForKind(kind: DraftForm["kind"]): string {
  switch (kind) {
    case "income":
    case "fund-addition":
      return t("field.source");
    case "adjustment":
      return t("field.reason");
    case "expense":
      return t("field.merchant");
    case "refund":
      return t("field.merchantOrSource");
    default:
      return t("field.merchantOrSource");
  }
}

function readStoredDrafts(): TransactionDraft[] {
  try {
    const stored = window.localStorage.getItem(draftsStorageKey);
    if (!stored) {
      return [];
    }

    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? (parsed as TransactionDraft[]) : [];
  } catch {
    return [];
  }
}


type StatusItem = { label: string; detail: string; tone: string; icon: LucideIcon; hideInShell?: boolean };
type HandoffCounts = { accounts: number; records: number; drafts: number; meals: number; media: number };
type AccountPageProps = Readonly<{
  headingId?: string;
  authState: AuthState;
  authMessage: string;
  cloudDataOwnerMatches: boolean;
  handoffCounts: HandoffCounts;
  storageStatus: Pick<StatusItem, "label" | "detail" | "tone">;
  identities: LinkedIdentity[];
  onSignIn: (email?: string, password?: string) => Promise<void>;
  onSignUp: (email?: string, password?: string) => Promise<void>;
  onRequestPasswordReset: (email?: string) => Promise<void>;
  onRecoverPasswordFromLink: (link?: string) => Promise<void>;
  onUpdatePassword: (password?: string) => Promise<void>;
  onSignInWithOAuth: (provider: OAuthProvider) => Promise<void>;
  onLinkIdentity: (provider: OAuthProvider) => Promise<void>;
  onUnlinkIdentity: (identity: LinkedIdentity) => Promise<void>;
  onClaimLocalWorkspace: () => void;
  cloudRestore: CloudRestore;
  onFindStatements: () => void;
  onSignOut: () => Promise<void>;
}>;

function disabledSyncStatus(online: boolean, authState: AuthState, localWorkspace: boolean): StatusItem {
  if (!online) {
    return { label: t("status.offline"), detail: t("status.offlineDetail"), icon: WifiOff, tone: "neutral" };
  }

  if (localWorkspace || authState === "signed-out") {
    return { label: t("status.localOnly"), detail: t("status.localOnlyDetail"), icon: CloudOff, tone: "neutral", hideInShell: true };
  }

  if (authState === "auth-error") {
    return { label: t("status.localOnly"), detail: t("status.localOnlyAuthErrorDetail"), icon: CloudOff, tone: "warn", hideInShell: true };
  }

  return { label: t("status.checkingCloud"), detail: t("status.checkingCloudDetail"), icon: Wifi, tone: "neutral" };
}

type EnabledSyncStatusInput = {
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  uploadCount: number;
  unavailableUploadCount: number;
  uploadErrorCount: number;
  firstError?: string;
  firstUploadError?: string;
};

function enabledSyncStatus({
  pendingCount,
  conflictCount,
  errorCount,
  uploadCount,
  unavailableUploadCount,
  uploadErrorCount,
  firstError,
  firstUploadError,
}: Readonly<EnabledSyncStatusInput>): StatusItem {
  if (conflictCount > 0) return { label: t("status.syncConflictsPending", { count: conflictCount }), detail: t("status.syncConflictsPendingDetail"), icon: CloudOff, tone: "danger" };
  if (errorCount > 0) return { label: t("status.syncErrors", { count: errorCount }), detail: firstError ? t("status.syncErrorsDetail", { error: firstError }) : t("status.syncErrorsDetailFallback"), icon: CloudOff, tone: "danger" };
  if (uploadErrorCount > 0) return { label: t("status.uploadErrors", { count: uploadErrorCount }), detail: firstUploadError ? t("status.uploadErrorsDetail", { error: firstUploadError }) : t("status.uploadErrorsDetailFallback"), icon: CloudOff, tone: "danger" };
  if (pendingCount > 0) return { label: t("status.syncPending", { count: pendingCount }), detail: t("status.syncPendingDetail"), icon: CloudOff, tone: "warn" };
  if (uploadCount > 0) {
    return { label: t("status.syncIncomplete"), detail: t("status.syncIncompleteDetail", { count: t("status.imagesCount", { count: uploadCount }) }), icon: CloudOff, tone: "warn" };
  }
  if (unavailableUploadCount > 0) {
    return { label: t("status.mediaReselect"), detail: t("status.mediaReselectDetail", { count: t("status.imagesCount", { count: unavailableUploadCount }) }), icon: CloudOff, tone: "warn" };
  }
  return { label: t("status.syncReady"), detail: t("status.syncReadyDetail"), icon: Wifi, tone: "neutral", hideInShell: true };
}

function syncStatusItem({
  authState,
  userId,
  enabled,
  blocked,
  online,
  pendingCount,
  conflictCount,
  errorCount,
  uploadCount,
  unavailableUploadCount,
  uploadErrorCount,
  firstUploadError,
  firstError,
}: Readonly<{
  authState: AuthState;
  userId: string;
  enabled: boolean;
  blocked: boolean;
  online: boolean;
  pendingCount: number;
  conflictCount: number;
  errorCount: number;
  uploadCount: number;
  unavailableUploadCount: number;
  uploadErrorCount: number;
  firstUploadError?: string;
  firstError?: string;
}>): StatusItem {
  if (blocked) {
    return { label: t("status.needsReview"), detail: t("status.needsReviewDetail"), icon: CloudOff, tone: "danger" };
  }
  return enabled ? enabledSyncStatus({
    pendingCount,
    conflictCount,
    errorCount,
    uploadCount,
    unavailableUploadCount,
    uploadErrorCount,
    firstError,
    firstUploadError,
  }) : disabledSyncStatus(online, authState, userId === "local-user");
}

function markCloudSyncRetryable(items: CloudSyncQueueItem[], message: string): CloudSyncQueueItem[] {
  return items.map((item) => {
    if (item.state !== "pending" && item.state !== "retryable-error") return item;
    return { ...item, state: "retryable-error", lastError: message, nextAttemptAt: new Date(Date.now() + 1_000).toISOString(), updatedAt: new Date().toISOString() };
  });
}

function mergeUploadedQueueItems(current: UploadQueueItem[], uploadedItems: UploadQueueItem[]): UploadQueueItem[] {
  const uploadedById = new Map(uploadedItems.map((item) => [item.id, item]));
  return current.map((item) => uploadedById.get(item.id) ?? item);
}

function removeUploadedFileReferences(files: Map<string, File>, uploadedItems: UploadQueueItem[]) {
  for (const item of uploadedItems) {
    if (item.status === "uploaded") files.delete(item.id);
  }
}

function releaseUploadCandidates(inFlight: Set<string>, candidates: Array<{ item: UploadQueueItem; file: File }>) {
  for (const { item } of candidates) inFlight.delete(item.id);
}

function draftReviewStatus(draftCount: number): StatusItem {
  return {
    label: draftCountLabel(draftCount),
    detail: draftCount > 0 ? t("draft.reviewDetailShort") : t("draft.reviewNoneDetail"),
    icon: draftCount > 0 ? AlertCircle : CheckCircle2,
    tone: draftCount > 0 ? "warn" : "good",
    hideInShell: true,
  };
}

function statusWhen(condition: boolean, item: StatusItem): StatusItem[] {
  return condition ? [item] : [];
}

function recordStorageStatus(recordCount: number, cloudSyncEnabled: boolean): StatusItem {
  if (cloudSyncEnabled) {
    return { label: t("status.recordsSynced", { count: recordCount }), detail: t("status.recordsSyncedDetail"), icon: Cloud, tone: "good", hideInShell: true };
  }
  return { label: t("status.recordsLocal", { count: recordCount }), detail: t("status.recordsLocalDetail"), icon: CloudOff, tone: "warn", hideInShell: true };
}

function buildStatusItems({
  authState,
  userId,
  cloudDataOwnerMatches,
  cloudSyncQueue,
  isOnline,
  draftCount,
  persistenceWarning,
  uploadCount,
  unavailableUploadCount,
  uploadErrorCount,
  firstUploadError,
  recordCount,
}: Readonly<{
  authState: AuthState;
  userId: string;
  cloudDataOwnerMatches: boolean;
  cloudSyncQueue: CloudSyncQueueItem[];
  isOnline: boolean;
  draftCount: number;
  persistenceWarning: boolean;
  uploadCount: number;
  unavailableUploadCount: number;
  uploadErrorCount: number;
  firstUploadError?: string;
  recordCount: number;
}>): StatusItem[] {
  const signedInCloudAccount = isSupabaseConfigured && authState === "signed-in" && userId !== "local-user";
  const cloudSyncEnabled = signedInCloudAccount && cloudDataOwnerMatches;
  const errorItems = cloudSyncQueue.filter((item) => item.state === "retryable-error" || item.state === "failed");
  const syncItem = syncStatusItem({
      authState,
      userId,
      enabled: cloudSyncEnabled,
      blocked: signedInCloudAccount && !cloudDataOwnerMatches,
      online: isOnline,
      pendingCount: cloudSyncQueue.filter((item) => item.state !== "synced").length,
      conflictCount: cloudSyncQueue.filter((item) => item.state === "conflict").length,
      errorCount: errorItems.length,
      uploadCount,
      unavailableUploadCount,
      uploadErrorCount,
      firstUploadError,
      firstError: errorItems.find((item) => item.lastError)?.lastError,
    });

  return [
    syncItem,
    draftReviewStatus(draftCount),
    ...statusWhen(persistenceWarning, { label: t("status.storageUnavailable"), detail: t("status.storageUnavailableDetail"), icon: AlertCircle, tone: "warn" }),
    ...statusWhen(draftCount > 0, { label: t("status.localDraftData"), detail: cloudSyncEnabled ? t("status.localDraftDataSyncedDetail") : t("status.localDraftDataLocalDetail"), icon: CloudOff, tone: "warn", hideInShell: true }),
    ...statusWhen(uploadCount > 0, { label: t("status.localImages", { count: uploadCount }), detail: t("status.localImagesDetail"), icon: CloudOff, tone: "warn" }),
    ...statusWhen(uploadErrorCount > 0, { label: t("status.imageUploadFailed", { count: uploadErrorCount }), detail: firstUploadError ? t("status.imageUploadFailedDetail", { error: firstUploadError }) : t("status.imageUploadFailedDetailFallback"), icon: CloudOff, tone: "danger" }),
    ...statusWhen(unavailableUploadCount > 0, { label: t("status.imageReselect", { count: unavailableUploadCount }), detail: t("status.imageReselectDetail"), icon: CloudOff, tone: "warn" }),
    ...statusWhen(recordCount > 0, recordStorageStatus(recordCount, cloudSyncEnabled)),
  ];
}

function shellStatusItems(items: StatusItem[]): StatusItem[] {
  return items.filter((item) => !item.hideInShell);
}

function StatusStrip({ items, compact = false }: Readonly<{ items: StatusItem[]; compact?: boolean }>) {
  const { t } = useI18n();
  if (items.length === 0) return null;

  return (
    <section className={`status-strip ${compact ? "status-strip-compact" : ""}`} aria-label={t("nav.appStatus")}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div className={`status-item ${item.tone}`} key={item.label} title={item.detail} aria-label={`${item.label}. ${item.detail}`}>
            <Icon size={16} aria-hidden="true" />
            <strong>{item.label}</strong>
          </div>
        );
      })}
    </section>
  );
}

function Brand({ caption, large = false }: Readonly<{ caption: string; large?: boolean }>) {
  const { t } = useI18n();
  return (
    <div className={`brand ${large ? "large" : ""}`}>
      <div className="brand-mark">
        <ReceiptText size={large ? 22 : 20} aria-hidden="true" />
      </div>
      <div>
        <p className="brand-name">{t("nav.brand")}</p>
        <p className="brand-caption">{caption}</p>
      </div>
    </div>
  );
}

function BottomNav({ route, waiting, navigate }: Readonly<{
  route: AppRoute;
  /** What waits for the user on a page, shown on the button that leads there. */
  waiting: Partial<Record<AppRoute, number>>;
  navigate: (item: NavItem) => void;
}>) {
  const { t: translate } = useI18n();
  return (
    <nav className="bottom-nav" aria-label={translate("nav.navAria")}>
      {navItems.map((item) => {
        const Icon = item.icon;
        // The bar is icon-only, so every glyph carries its item alone and the
        // caption below is the accessible name rather than a visible label. The
        // center 新增 button is the raised FAB (ADR 0006), drawn larger and
        // heavier than the flat items beside it.
        const isCreate = item.route === "capture";
        const waitingCount = waiting[item.route] ?? 0;
        return (
          <button
            className={`nav-item nav-item-${item.route} ${route === item.route ? "active" : ""} ${isCreate ? "nav-create" : ""}`}
            key={item.route}
            type="button"
            aria-current={route === item.route ? "page" : undefined}
            onClick={() => navigate(item)}
          >
            <span className="nav-icon" aria-hidden="true">
              <Icon size={isCreate ? 26 : 24} strokeWidth={isCreate ? 2.5 : 2} />
            </span>
            <span className="nav-caption">{translate(item.labelKey)}</span>
            {waitingCount > 0 ? (
              <>
                <span className="nav-badge" aria-hidden="true">{waitingCount}</span>
                <span className="visually-hidden">, {translate("nav.reviewCount", { count: waitingCount })}</span>
              </>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

function WorkspaceHeader({ route, statusItems, headerAction }: Readonly<{
  route: AppRoute;
  statusItems: StatusItem[];
  // Replaces the status strip on routes that host their own header control
  // (e.g. the 整段口說/逐欄口說 switch on the voice capture page).
  headerAction?: ReactNode;
}>) {
  const { t } = useI18n();
  return (
    <section className="page-header" aria-labelledby="page-title">
      <header className="topbar">
        <div className="topbar-title">
          <h1 id="page-title">{routeTitle(route)}</h1>
        </div>
        {headerAction ?? <StatusStrip items={statusItems} compact />}
      </header>
    </section>
  );
}

function routeFromLocation(): AppLocation {
  if (window.location.pathname === "/overview") {
    window.history.replaceState(null, "", "/");
  }

  const segments = window.location.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));

  for (const definition of routeDefinitions) {
    if (definition.segments.length !== segments.length) {
      continue;
    }

    const params: Record<string, string> = {};
    const matches = definition.segments.every((segment, index) => {
      const value = segments[index];
      if (segment.startsWith(":")) {
        params[segment.slice(1)] = value;
        return true;
      }
      return segment === value;
    });

    if (matches) {
      return { route: definition.route, params };
    }
  }

  return { route: "not-found", params: {} };
}

export function App() {
  // Read before the app is used, so neither signing in nor setting up comes first.
  if (window.location.pathname.replace(/\/$/u, "") === "/privacy") return <PrivacyPage />;
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  );
}

// 深色 default, with 淺色 / 跟隨系統 options. Applies the resolved theme to
// <html data-theme> (styles.css variables), persists the choice, and follows
// the OS preference while the mode is 跟隨系統. See src/appShell/theme.ts.
function useThemeMode() {
  const [mode, setMode] = useState<ThemeMode>(readStoredTheme);

  useEffect(() => {
    const apply = () => applyResolvedTheme(resolveTheme(mode));
    apply();
    writeStoredTheme(mode);
    if (mode === "system") {
      const media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", apply);
      return () => media.removeEventListener("change", apply);
    }
    return undefined;
  }, [mode]);

  return [mode, setMode] as const;
}

function AuthenticatedApp() {
  const [location, setLocation] = useState<AppLocation>(routeFromLocation);
  const [themeMode, setThemeMode] = useThemeMode();
  const { state: authState, userId, message: authMessage, signIn, signUp, requestPasswordReset, recoverPasswordFromLink, updatePassword, signInWithOAuth, identities, linkIdentity, unlinkIdentity, signOut } = useAuth();
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [accounts, setAccounts] = useState<LocalAccount[]>(readStoredAccounts);
  const [onboardingCompleted, setOnboardingCompleted] = useState(readOnboardingCompleted);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [meals, setMeals] = useState<MealEntry[]>(readStoredMeals);
  const [scans, setScans] = useState<TemporaryScan[]>(() => expireTemporaryScans(readStoredScans()));
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>(readStoredUploadQueue);
  const [mediaPreviewUrls, setMediaPreviewUrls] = useState<Record<string, string>>({});
  const mediaPreviewUrlsRef = useRef(new Map<string, string>());
  const pendingMediaFilesRef = useRef(new Map<string, File>());
  const mediaUploadsInFlightRef = useRef(new Set<string>());
  const uploadQueueRef = useRef(uploadQueue);
  uploadQueueRef.current = uploadQueue;
  // What the device would not take the last time it was written.
  const [unsaved, setUnsaved] = useState<readonly string[]>([]);
  const [ownerUnsaved, setOwnerUnsaved] = useState(false);
  const persistenceWarning = ownerUnsaved || unsaved.length > 0;
  const [aiEntityPolicy, setAiEntityPolicy] = useState<AiEntityPolicy>(readAiEntityPolicy);
  const [deleteAction, setDeleteAction] = useState<DeleteAction>(readDeleteAction);
  const [negativeBalancePolicy, setNegativeBalancePolicy] = useState<NegativeBalancePolicy>(readNegativeBalancePolicy);
  const [customCategories, setCustomCategories] = useState<string[]>(readStoredCategories);
  const [drafts, setDrafts] = useState<TransactionDraft[]>(readStoredDrafts);
  const [draftToEdit, setDraftToEdit] = useState<TransactionDraft | null>(null);
  // Which capture mode the 新增 header switch shows; shared with the panel.
  // Defaults to 整段口說 (mode A): like modern voice apps (Voinance/念帳),
  // users want to speak one sentence and let AI extract all fields into a review card.
  // An entry left half answered in 逐欄口說 opens there again.
  const [voiceCaptureMode, setVoiceCaptureMode] = useState<"a" | "b">(() => readPendingSteps().step > 0 ? "b" : "a");
  const [records, setRecords] = useState<LocalLedgerRecord[]>(readStoredRecords);
  const [auditEvents, setAuditEvents] = useState<LocalAuditEvent[]>(readStoredAuditEvents);
  const [cloudSyncQueue, setCloudSyncQueue] = useState<CloudSyncQueueItem[]>(readStoredCloudSyncQueue);
  const [localDataOwner, setLocalDataOwner] = useState(readLocalDataOwner);
  const cloudSyncInFlight = useRef(false);
  const [cloudSyncTurn, setCloudSyncTurn] = useState(0);
  const route = location.route;
  const draftCount = drafts.length;
  const waitingScanCount = scans.filter((scan) => scan.state === "temporary" || scan.state === "retained").length;
  const recordCount = records.length;

  usePersisted(draftsStorageKey, drafts, writeJson, setUnsaved, readStoredDrafts, setDrafts);

  useEffect(() => {
    writeAiEntityPolicy(aiEntityPolicy);
  }, [aiEntityPolicy]);

  useEffect(() => {
    writeDeleteAction(deleteAction);
  }, [deleteAction]);

  useEffect(() => {
    writeNegativeBalancePolicy(negativeBalancePolicy);
  }, [negativeBalancePolicy]);

  useEffect(() => {
    try {
      window.localStorage.setItem(categoriesStorageKey, JSON.stringify(customCategories));
    } catch {
      // Category persistence is best effort while the account and record stores remain local-first.
    }
  }, [customCategories]);

  usePersisted(recordsStorageKey, records, writeList, setUnsaved, readStoredRecords, setRecords);
  usePersisted(accountsStorageKey, accounts, writeJson, setUnsaved, readStoredAccounts, setAccounts);
  usePersisted(auditEventsStorageKey, auditEvents, writeList, setUnsaved, readStoredAuditEvents, setAuditEvents);
  usePersisted(onboardingStorageKey, onboardingCompleted, writeJson, setUnsaved, readOnboardingCompleted, setOnboardingCompleted);
  usePersisted(mealsStorageKey, meals, writeJson, setUnsaved, readStoredMeals, setMeals);
  usePersisted(scansStorageKey, scans, writeJson, setUnsaved, readStoredScans, setScans);
  usePersisted(uploadQueueStorageKey, uploadQueue, writeJson, setUnsaved, readStoredUploadQueue, setUploadQueue);
  usePersisted(cloudSyncQueueStorageKey, cloudSyncQueue, writeList, setUnsaved, readStoredCloudSyncQueue, setCloudSyncQueue);
  useEffect(() => {
    const hasLocalData = accounts.length > 0 || records.length > 0 || drafts.length > 0 || meals.length > 0 || scans.length > 0 || uploadQueue.length > 0;
    const localWorkspace = authState !== "signed-in";
    const ownerForEmptyWorkspace = localWorkspace ? "local-user" : userId;
    // Nothing was recorded before signing in, so there is nothing to ask about.
    const unusedLocalWorkspace = localDataOwner === "local-user" && !localWorkspace && !hasLocalData;
    if ((!localDataOwner || unusedLocalWorkspace) && (hasLocalData ? localWorkspace : Boolean(ownerForEmptyWorkspace))) {
      try {
        window.localStorage.setItem(localDataOwnerStorageKey, ownerForEmptyWorkspace);
      } catch {
        setOwnerUnsaved(true);
      }
      setLocalDataOwner(ownerForEmptyWorkspace);
    }
  }, [accounts.length, authState, drafts.length, localDataOwner, meals.length, records.length, scans.length, uploadQueue.length, userId]);

  const cloudDataOwnerMatches = localDataOwner === userId;

  useEffect(() => () => {
    const revokeObjectUrl = window.URL.revokeObjectURL?.bind(window.URL);
    if (revokeObjectUrl) mediaPreviewUrlsRef.current.forEach((url) => revokeObjectUrl(url));
    mediaPreviewUrlsRef.current.clear();
    pendingMediaFilesRef.current.clear();
    mediaUploadsInFlightRef.current.clear();
  }, []);

  const clearMediaPreviews = useCallback((ids: Iterable<string>) => {
    const idsToClear = new Set(ids);
    if (idsToClear.size === 0) return;
    const revokeObjectUrl = window.URL.revokeObjectURL?.bind(window.URL);
    idsToClear.forEach((id) => {
      const url = mediaPreviewUrlsRef.current.get(id);
      if (url && revokeObjectUrl) revokeObjectUrl(url);
      mediaPreviewUrlsRef.current.delete(id);
    });
    setMediaPreviewUrls((current) => Object.fromEntries(
      Object.entries(current).filter(([id]) => !idsToClear.has(id)),
    ));
  }, []);

  const uploadPendingFiles = useCallback((items: UploadQueueItem[]) => {
    if (!supabase || !isSupabaseConfigured || authState !== "signed-in" || !userId || userId === "local-user" || !cloudDataOwnerMatches || !isOnline) {
      return;
    }

    const candidates = items.flatMap((item) => {
      const file = pendingMediaFilesRef.current.get(item.id);
      if (!file || item.status === "uploaded" || mediaUploadsInFlightRef.current.has(item.id)) return [];
      mediaUploadsInFlightRef.current.add(item.id);
      return [{ item, file }];
    });
    if (candidates.length === 0) return;

    const uploadClient = supabase as unknown as SignedUploadClient;
    const now = new Date().toISOString();
    Promise.all(candidates.map(({ item, file }) => uploadMediaFile(uploadClient, file, item, now)))
      .then((uploadedItems) => {
        removeUploadedFileReferences(pendingMediaFilesRef.current, uploadedItems);
        setUploadQueue((current) => mergeUploadedQueueItems(current, uploadedItems));
      })
      .finally(() => {
        releaseUploadCandidates(mediaUploadsInFlightRef.current, candidates);
      });
  }, [authState, cloudDataOwnerMatches, isOnline, userId]);

  const showMediaPreviews = useCallback((files: ReadonlyMap<string, File>) => {
    const createObjectUrl = window.URL.createObjectURL?.bind(window.URL);
    if (!createObjectUrl || files.size === 0) return;
    const previews = new Map([...files].map(([id, file]) => [id, createObjectUrl(file)]));
    previews.forEach((url, id) => mediaPreviewUrlsRef.current.set(id, url));
    setMediaPreviewUrls((current) => ({ ...current, ...Object.fromEntries(previews) }));
  }, []);

  const queueUploads = (items: UploadQueueItem[], files: File[] = []) => {
    // Picking the original again replaces an entry whose photo was lost. A photo
    // that is still here stays: phones name every camera shot image.jpg.
    const replacementNames = new Set(items.map((item) => item.name));
    const replaced = (item: UploadQueueItem) => item.status !== "uploaded" && item.bytesStatus === "metadata-only" && replacementNames.has(item.name);
    const replacedIds = uploadQueue.filter(replaced).map((item) => item.id);
    clearMediaPreviews(replacedIds);
    deletePhotos(replacedIds).catch(() => undefined);
    replacedIds.forEach((id) => {
      pendingMediaFilesRef.current.delete(id);
      mediaUploadsInFlightRef.current.delete(id);
    });

    const chosen = new Map(items.flatMap((item, index) => files[index] ? [[item.id, files[index]] as const] : []));
    chosen.forEach((file, id) => pendingMediaFilesRef.current.set(id, file));
    showMediaPreviews(chosen);
    storePhotos([...chosen].map(([id, file]) => ({ id, file }))).catch(() => undefined);

    setUploadQueue((current) => [...current.filter((item) => !replaced(item)), ...items]);
    uploadPendingFiles(items);
  };

  useEffect(() => {
    uploadPendingFiles(uploadQueueRef.current);
  }, [uploadPendingFiles]);

  // Photos taken on an earlier visit come back from the photo store.
  const uploadPendingFilesRef = useRef(uploadPendingFiles);
  uploadPendingFilesRef.current = uploadPendingFiles;
  useEffect(() => {
    let open = true;
    const ids = new Set(uploadQueueRef.current.map((item) => item.id));
    loadPhotos(ids).then((files) => {
      if (!open || files.size === 0) return;
      const waiting = uploadQueueRef.current.filter((item) => files.has(item.id) && item.status !== "uploaded");
      waiting.forEach((item) => {
        const file = files.get(item.id);
        if (file) pendingMediaFilesRef.current.set(item.id, file);
      });
      showMediaPreviews(files);
      setUploadQueue((current) => current.map((item) => files.has(item.id) ? { ...item, bytesStatus: "available" } : item));
      uploadPendingFilesRef.current(waiting);
    }).catch(() => undefined);
    return () => { open = false; };
  }, [showMediaPreviews]);

  const clearUploads = useCallback((ids: string[]) => {
    const idsToClear = new Set(ids);
    if (idsToClear.size === 0) return;
    clearMediaPreviews(idsToClear);
    idsToClear.forEach((id) => {
      pendingMediaFilesRef.current.delete(id);
      mediaUploadsInFlightRef.current.delete(id);
    });
    deletePhotos(idsToClear).catch(() => undefined);
    setUploadQueue((current) => current.filter((item) => !idsToClear.has(item.id)));
    setCloudSyncQueue((current) => current.filter((item) => item.target !== "media" || !idsToClear.has(item.targetId)));
  }, [clearMediaPreviews]);

  useEffect(() => {
    const activeScanIds = new Set(scans
      .filter((scan) => scan.state === "temporary" || scan.state === "retained")
      .map((scan) => scan.id));
    const orphanedIds = uploadQueue
      .filter((item) => (item.kind === "invoice-scan" || item.kind === "receipt-scan") && !activeScanIds.has(item.id))
      .map((item) => item.id);
    if (orphanedIds.length > 0) clearUploads(orphanedIds);
  }, [clearUploads, scans, uploadQueue]);

  useEffect(() => {
    if (authState !== "signed-in" || !userId || userId === "local-user" || !cloudDataOwnerMatches) return;
    const hasForeignOwnedState = records.some((record) => record.userId !== userId)
      || auditEvents.some((event) => event.userId !== userId);
    if (!hasForeignOwnedState) return;

    const now = new Date().toISOString();
    const rebound = rebindLocalWorkspace(records, auditEvents, userId);
    setRecords(rebound.records);
    setAuditEvents(rebound.auditEvents);
    setCloudSyncQueue((current) => current.map((item) => item.state === "retryable-error" || item.state === "failed"
      ? { ...item, state: "pending", attempts: 0, nextAttemptAt: now, lastError: "", updatedAt: now }
      : item));
  }, [auditEvents, authState, cloudDataOwnerMatches, records, userId]);

  const claimLocalWorkspace = useCallback(() => {
    if (authState !== "signed-in" || !userId || userId === "local-user") return;
    const now = new Date().toISOString();
    const rebound = rebindLocalWorkspace(records, auditEvents, userId);
    try {
      window.localStorage.setItem(localDataOwnerStorageKey, userId);
    } catch {
      setOwnerUnsaved(true);
      return;
    }
    setRecords(rebound.records);
    setAuditEvents(rebound.auditEvents);
    setCloudSyncQueue((current) => current.map((item) => item.state === "retryable-error" || item.state === "failed"
      ? { ...item, state: "pending", attempts: 0, nextAttemptAt: now, lastError: "", updatedAt: now }
      : item));
    setLocalDataOwner(userId);
  }, [auditEvents, authState, records, userId]);

  useEffect(() => {
    if (!isSupabaseConfigured || authState !== "signed-in" || !userId || userId === "local-user" || !cloudDataOwnerMatches) return;
    const now = new Date().toISOString();
    setCloudSyncQueue((current) => enqueueLocalChanges({
      queue: current,
      accounts,
      records,
      drafts,
      meals,
      media: uploadQueue,
      scans,
      now,
    }));
  }, [accounts, authState, cloudDataOwnerMatches, drafts, meals, records, scans, uploadQueue, userId]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || authState !== "signed-in" || !userId || userId === "local-user" || !cloudDataOwnerMatches || !isOnline || cloudSyncInFlight.current) {
      return;
    }

    const wait = nextCloudSyncIn(cloudSyncQueue, new Date().toISOString());
    if (wait === null) return;
    if (wait > 0) {
      const timer = window.setTimeout(() => setCloudSyncTurn((turn) => turn + 1), wait);
      return () => window.clearTimeout(timer);
    }

    cloudSyncInFlight.current = true;
    const rawClient = supabase as unknown as RawSupabaseClient;
    const client = createSupabasePersistenceClient(rawClient);
    const referenceClient = createSupabaseReferenceBootstrapClient(rawClient);
    const now = new Date().toISOString();
    const queueSnapshot = cloudSyncQueue;

    const categories = [...new Set([...readStoredCategories(), ...records.map((record) => record.category)].map((value) => value.trim()).filter(Boolean))];
    const merchantKinds = new Set(["expense", "refund", "unresolved-expense"]);
    const merchants = [...new Set(records.filter((record) => merchantKinds.has(record.kind)).map((record) => record.counterparty.trim()).filter(Boolean))];
    const tags = [...new Set(records.flatMap((record) => record.tags ?? []).map((value) => value.trim()).filter(Boolean))];
    const events = [...new Set(records.map((record) => record.event ?? "").map((value) => value.trim()).filter(Boolean))];
    syncLocalChanges({
      client,
      referenceClient,
      userId,
      accounts,
      categories,
      aliases: readStoredAliases(),
      merchants,
      tags,
      events,
      auditEvents,
      records,
      drafts,
      meals,
      media: uploadQueue,
      scans,
      queue: queueSnapshot,
      now,
    }).then((result) => {
      setRecords((current) => mergeSyncedRecords(current, result.records));
      setMeals((current) => mergeSyncedItems(current, result.meals));
      setUploadQueue((current) => mergeSyncedItems(current, result.media));
      setScans((current) => mergeSyncedScans(current, result.scans));
      setCloudSyncQueue((current) => mergeSyncedQueue(current, result.queue, queueSnapshot));
    }).catch((error: unknown) => {
      console.error(error);
      setCloudSyncQueue((current) => markCloudSyncRetryable(current, t("cloud.unreachable")));
    }).finally(() => {
      cloudSyncInFlight.current = false;
      // Whatever was queued while this ran found the way taken.
      setCloudSyncTurn((turn) => turn + 1);
    });
    return undefined;
  }, [accounts, authState, cloudDataOwnerMatches, cloudSyncQueue, cloudSyncTurn, drafts, isOnline, meals, records, scans, uploadQueue, userId]);

  const cloudReader = useMemo(
    () => supabase && isSupabaseConfigured && authState === "signed-in" && userId && userId !== "local-user" && cloudDataOwnerMatches && isOnline
      ? createSupabaseReader(supabase as unknown as RawSupabaseClient)
      : null,
    [authState, cloudDataOwnerMatches, isOnline, userId],
  );
  const cloudRestore = useCloudRestore({
    reader: cloudReader,
    userId,
    accounts,
    records,
    removedIds: cloudSyncQueue.filter((item) => item.target === "removal").map((item) => item.targetId),
    onRestored: (missing) => {
      setAccounts((current) => [...current, ...missing.accounts]);
      setRecords((current) => [...current, ...missing.records]);
      setCustomCategories((current) => withCategoriesOf(missing.records, current));
    },
  });

  useEffect(() => {
    const handlePopState = () => setLocation(routeFromLocation());
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ left: 0, top: 0 });
  }, [location]);

  const queueRecordBundle = (bundleRecords: LocalLedgerRecord[]) => {
    const now = new Date().toISOString();
    setCloudSyncQueue((current) => bundleRecords.reduce(
      (next, record) => enqueueRecordSync(next, record, now),
      current,
    ));
  };

  const keepVersion = (record: LocalLedgerRecord, side: "device" | "cloud", cloud: CloudVersion) => {
    const now = new Date().toISOString();
    if (side === "device") {
      const kept = keepDeviceVersion(record, cloud.record, now);
      setRecords((current) => current.map((item) => item.id === record.id ? kept.record : item));
      setAuditEvents((current) => [...current, kept.auditEvent]);
      queueRecordBundle([kept.record]);
      return;
    }
    setAccounts((current) => [...current, ...cloud.accounts.filter((account) => current.every((item) => item.id !== account.id))]);
    setRecords((current) => current.map((item) => item.id === record.id ? keepCloudVersion(record, cloud.record) : item));
    // What is here is what the cloud has, so nothing is left to send.
    setCloudSyncQueue((current) => current.filter((item) => item.target !== "record" || item.targetId !== record.id));
  };

  const repeats = useRepeats({
    records,
    setRecords,
    accounts,
    userId: authState === "signed-in" && cloudDataOwnerMatches && userId !== "local-user" ? userId : "local-user",
    negativeBalancePolicy,
    onWritten: (created, events) => {
      setAuditEvents((current) => [...current, ...events]);
      queueRecordBundle(created);
    },
  });

  const hasRecords = records.length > 0;
  useEffect(() => {
    if (hasRecords) keepStorage();
  }, [hasRecords]);

  const openLedger = (filter?: LedgerPreset) => {
    navigate(navItemFor("ledger"));
    if (filter) setLedgerFilter(filter);
  };

  const { t } = useI18n();
  const statusItems = useMemo(() => buildStatusItems({
    authState,
    userId,
    cloudDataOwnerMatches,
    cloudSyncQueue,
    isOnline,
    draftCount,
    persistenceWarning,
    uploadCount: uploadQueue.filter((item) => item.status !== "uploaded" && item.status !== "failed" && item.bytesStatus !== "metadata-only").length,
    unavailableUploadCount: uploadQueue.filter((item) => item.status !== "uploaded" && item.bytesStatus === "metadata-only").length,
    uploadErrorCount: uploadQueue.filter((item) => item.status === "failed").length,
    firstUploadError: uploadQueue.find((item) => item.status === "failed" && item.error)?.error,
    recordCount,
  }), [authState, cloudDataOwnerMatches, cloudSyncQueue, draftCount, isOnline, persistenceWarning, recordCount, t, uploadQueue, userId]);

  const usual = useMemo(() => usualCategories(records, localToday()), [records]);

  // What 明細 opens filtered to when it is reached from a figure on 概覽.
  const [ledgerFilter, setLedgerFilter] = useState<LedgerPreset | null>(null);
  const navigate = (item: NavItem) => {
    setLedgerFilter(null);
    // Leaving the form leaves the draft it was opened for; it stays in the queue.
    setDraftToEdit(null);
    window.history.pushState(null, "", item.path);
    setLocation({ route: item.route, params: {} });
  };

  if (onboardingOpen) {
    return (
      <OnboardingPage
        onComplete={() => { setOnboardingCompleted(true); setOnboardingOpen(false); }}
        onAddAccount={(account) => setAccounts((current) => [...current, account])}
        onApplyDefaultTaxonomy={() => {
          const next = applyDefaultTaxonomy({
            categories: readStoredCategories(),
            tags: readStoredLabels(tagsStorageKey),
            aliases: readStoredAliases(),
          });

          setCustomCategories(next.categories);
          try {
            window.localStorage.setItem(tagsStorageKey, JSON.stringify(next.tags));
            window.localStorage.setItem(aliasesStorageKey, JSON.stringify(next.aliases));
          } catch {
            // Taxonomy seed is best effort in local development.
          }
        }}
          onSaveInitialFunding={(account, draft) => {
            const now = new Date().toISOString();
            const bundle = createOfficialRecordBundle(draft, [account, ...accounts], {
              userId: authState === "signed-in" && cloudDataOwnerMatches && userId !== "local-user" ? userId : "local-user",
            recordId: `record-${draft.id}`,
            idempotencyKey: `onboarding:${draft.id}`,
            createdAt: now,
          });

          if (!bundle) {
            return false;
          }

          setRecords((current) => appendIdempotentRecords(current, bundle));
          setAuditEvents((current) => [...current, ...bundle.auditEvents]);
          queueRecordBundle(bundle.records);
          return true;
        }}
      />
    );
  }

  return (
    <UsualCategories.Provider value={usual}>
    <main className="app-shell">
      <BottomNav
        route={route}
        waiting={{ ledger: draftCount, zone: waitingScanCount }}
        navigate={navigate}
      />

      <section className={`workspace${route === "capture" ? " workspace-voice" : ""}`}>
        <WorkspaceHeader
          route={route}
          statusItems={route !== "settings" && route !== "capture" ? shellStatusItems(statusItems) : []}
          headerAction={route === "capture" ? <AiModeSwitch mode={voiceCaptureMode} onModeChange={setVoiceCaptureMode} /> : undefined}
        />
        {renderRoute({
          route,
          authState,
          userId,
          authMessage,
          cloudDataOwnerMatches,
          storageStatus: statusItems[0],
          handoffCounts: {
            accounts: accounts.length,
            records: records.length,
            drafts: drafts.length,
            meals: meals.length,
            media: uploadQueue.length,
          },
          drafts,
          setDrafts,
          draftToEdit,
          setDraftToEdit,
          records,
          setRecords,
          setAuditEvents,
          setCloudSyncQueue,
          queueRecordBundle,
          repeats,
          cloudSyncIssues: cloudSyncQueue.filter((item) => item.state === "retryable-error" || item.state === "failed" || item.state === "conflict"),
          onRetryCloudSyncItem: (id) => setCloudSyncQueue((current) => retryCloudSyncItem(current, id, new Date().toISOString())),
          accounts,
          setAccounts,
          aiEntityPolicy,
          setAiEntityPolicy,
          deleteAction,
          setDeleteAction,
          negativeBalancePolicy,
          setNegativeBalancePolicy,
          customCategories,
          setCustomCategories,
          themeMode,
          onThemeModeChange: setThemeMode,
          navigate,
          ledgerFilter,
          onOpenLedger: openLedger,
          onReopenOnboarding: () => setOnboardingOpen(true),
          onSignIn: signIn,
          onSignUp: signUp,
          onRequestPasswordReset: requestPasswordReset,
          onRecoverPasswordFromLink: recoverPasswordFromLink,
          onUpdatePassword: updatePassword,
          onSignInWithOAuth: signInWithOAuth,
          identities,
          onLinkIdentity: linkIdentity,
          onUnlinkIdentity: unlinkIdentity,
          onClaimLocalWorkspace: claimLocalWorkspace,
          cloudRestore,
          readCloudVersion: (record) => cloudReader ? readCloudVersion(cloudReader, record, { accounts, records }, userId) : Promise.resolve(null),
          onKeepVersion: keepVersion,
          onSignOut: signOut,
          meals,
          onSaveMeal: (meal) => setMeals((current) => [...current, meal]),
          onDeleteMeal: (meal) => {
            setMeals((current) => current.filter((item) => item.id !== meal.id));
            setCloudSyncQueue((current) => current.filter((item) => item.target !== "meal" || item.targetId !== meal.id));
            const ids = new Set(meal.mediaAssetIds);
            clearUploads(uploadQueue.filter((item) => ids.has(item.id) && item.status !== "uploaded").map((item) => item.id));
          },
          scans,
          onSaveScans: (nextScans) => setScans((current) => [...current, ...nextScans]),
          onUpdateScan: (scan) => setScans((current) => current.map((item) => item.id === scan.id ? scan : item)),
          uploadQueue,
          mediaPreviewUrls,
          onQueueUploads: queueUploads,
          onClearUploads: clearUploads,
          voiceCaptureMode,
          setVoiceCaptureMode,
        })}
      </section>
    </main>
    </UsualCategories.Provider>
  );
}

function OnboardingPage({ onComplete, onAddAccount, onApplyDefaultTaxonomy, onSaveInitialFunding }: Readonly<{
  onComplete: () => void;
  onAddAccount: (account: LocalAccount) => void;
  onApplyDefaultTaxonomy: () => void;
  onSaveInitialFunding: (account: LocalAccount, draft: TransactionDraft) => boolean;
}>) {
  const [accountName, setAccountName] = useState("");
  const [accountType, setAccountType] = useState("cash");
  const [currency, setCurrency] = useState("TWD");
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(true);
  const [balanceMode, setBalanceMode] = useState<"zero" | "current">("zero");
  const [balance, setBalance] = useState("");
  const [balanceDate, setBalanceDate] = useState(localToday());
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const account = createLocalAccount(accountName, currency, crypto.randomUUID(), accountType, allowNegativeBalance);

    if (!account) {
      setError(t("capture.quickAccountNameCurrencyRequired"));
      return;
    }

    if (balanceMode === "current") {
      const draft = createInitialFundingDraft({ account: account.name, amount: balance, currency: account.currency, date: balanceDate }, `fund-${account.id}`);
      if (!draft || !onSaveInitialFunding(account, draft)) {
        setError(t("settings.currentBalanceInvalid"));
        return;
      }
    }

    onAddAccount(account);
    onApplyDefaultTaxonomy();
    onComplete();
  };

  return (
    <main className="signed-out-shell">
      <section className="signed-out-panel onboarding-panel">
        <Brand caption={t("settings.onboardingCaption")} large />
        <div>
          <p className="eyebrow">{t("settings.onboardingEyebrow")}</p>
          <h1>{t("settings.onboardingTitle")}</h1>
          <p className="lede">{t("settings.onboardingLede")}</p>
        </div>
        <form className="onboarding-form" noValidate onSubmit={submit}>
          <OnboardingFields
            accountName={accountName}
            accountType={accountType}
            currency={currency}
            allowNegativeBalance={allowNegativeBalance}
            balanceMode={balanceMode}
            balance={balance}
            balanceDate={balanceDate}
            onAccountNameChange={setAccountName}
            onAccountTypeChange={setAccountType}
            onCurrencyChange={setCurrency}
            onAllowNegativeBalanceChange={setAllowNegativeBalance}
            onBalanceModeChange={setBalanceMode}
            onBalanceChange={setBalance}
            onBalanceDateChange={setBalanceDate}
          />
          <OnboardingActions onComplete={onComplete} />
          {error ? <p className="quick-account-error" role="alert">{error}</p> : null}
        </form>
      </section>
    </main>
  );
}

function OnboardingFields({
  accountName,
  accountType,
  currency,
  allowNegativeBalance,
  balanceMode,
  balance,
  balanceDate,
  onAccountNameChange,
  onAccountTypeChange,
  onCurrencyChange,
  onAllowNegativeBalanceChange,
  onBalanceModeChange,
  onBalanceChange,
  onBalanceDateChange,
}: Readonly<{
  accountName: string;
  accountType: string;
  currency: string;
  allowNegativeBalance: boolean;
  balanceMode: "zero" | "current";
  balance: string;
  balanceDate: string;
  onAccountNameChange: (value: string) => void;
  onAccountTypeChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  onAllowNegativeBalanceChange: (value: boolean) => void;
  onBalanceModeChange: (value: "zero" | "current") => void;
  onBalanceChange: (value: string) => void;
  onBalanceDateChange: (value: string) => void;
}>) {
  const { t } = useI18n();
  return (
    <>
      <label>
        <span>{t("field.accountName")}</span>
        <input required value={accountName} onChange={(event) => onAccountNameChange(event.target.value)} placeholder={t("capture.dailyWalletPlaceholder")} />
      </label>
      <label>
        <span>{t("field.accountType")}</span>
        <select value={accountType} onChange={(event) => onAccountTypeChange(event.target.value)}>
          <option value="cash">{t("field.accountTypeCash")}</option>
          <option value="bank">{t("field.accountTypeBank")}</option>
          <option value="card">{t("field.accountTypeCard")}</option>
          <option value="wallet">{t("field.accountTypeWallet")}</option>
          <option value="other">{t("field.accountTypeOther")}</option>
        </select>
      </label>
      <label>
        <span>{t("field.currency")}</span>
        <select value={currency} onChange={(event) => onCurrencyChange(event.target.value)}>
          <option value="TWD">TWD</option>
          <option value="JPY">JPY</option>
          <option value="USD">USD</option>
        </select>
      </label>
      <label className="checkbox-row">
        <input type="checkbox" checked={allowNegativeBalance} onChange={(event) => onAllowNegativeBalanceChange(event.target.checked)} />
        <span>{t("capture.allowNegativeBalance")}</span>
      </label>
      <fieldset>
        <legend>{t("field.initialBalance")}</legend>
        <label className="radio-row"><input type="radio" checked={balanceMode === "zero"} onChange={() => onBalanceModeChange("zero")} /> <span>{t("capture.startFromZero")}</span></label>
        <label className="radio-row"><input type="radio" checked={balanceMode === "current"} onChange={() => onBalanceModeChange("current")} /> <span>{t("capture.enterCurrentBalance")}</span></label>
      </fieldset>
      {balanceMode === "current" ? <div className="onboarding-balance-fields">
        <AmountField id="onboarding-current-balance" label={t("field.currentBalance")} required value={balance} onChange={onBalanceChange} placeholder={t("capture.balancePlaceholder")} />
        <label>
          <span>{t("field.asOfDate")}</span>
          <input required type="date" value={balanceDate} onChange={(event) => onBalanceDateChange(event.target.value)} />
        </label>
      </div> : null}
    </>
  );
}

function OnboardingActions({ onComplete }: Readonly<{ onComplete: () => void }>) {
  const { t } = useI18n();
  return (
    <div className="onboarding-actions">
      <button className="primary-action" type="submit">{t("settings.createAccount")}</button>
      <button className="quiet-action" type="button" onClick={onComplete}>{t("settings.browseWorkspace")}</button>
    </div>
  );
}

type RouteRenderContext = {
  ledgerFilter: LedgerPreset | null;
  onOpenLedger: (filter?: LedgerPreset) => void;
  route: AppRoute;
  authState: AuthState;
  userId: string;
  authMessage: string;
  cloudDataOwnerMatches: boolean;
  storageStatus: Pick<StatusItem, "label" | "detail" | "tone">;
  handoffCounts: HandoffCounts;
  drafts: TransactionDraft[];
  setDrafts: Dispatch<SetStateAction<TransactionDraft[]>>;
  draftToEdit: TransactionDraft | null;
  setDraftToEdit: Dispatch<SetStateAction<TransactionDraft | null>>;
  records: LocalLedgerRecord[];
  setRecords: Dispatch<SetStateAction<LocalLedgerRecord[]>>;
  setAuditEvents: Dispatch<SetStateAction<LocalAuditEvent[]>>;
  setCloudSyncQueue: Dispatch<SetStateAction<CloudSyncQueueItem[]>>;
  queueRecordBundle: (records: LocalLedgerRecord[]) => void;
  repeats: Repeats;
  cloudSyncIssues: CloudSyncQueueItem[];
  onRetryCloudSyncItem: (id: string) => void;
  accounts: LocalAccount[];
  setAccounts: Dispatch<SetStateAction<LocalAccount[]>>;
  aiEntityPolicy: AiEntityPolicy;
  setAiEntityPolicy: Dispatch<SetStateAction<AiEntityPolicy>>;
  deleteAction: DeleteAction;
  setDeleteAction: Dispatch<SetStateAction<DeleteAction>>;
  negativeBalancePolicy: NegativeBalancePolicy;
  setNegativeBalancePolicy: Dispatch<SetStateAction<NegativeBalancePolicy>>;
  customCategories: string[];
  setCustomCategories: Dispatch<SetStateAction<string[]>>;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  navigate: (item: NavItem) => void;
  onReopenOnboarding: () => void;
  onSignIn: (email?: string, password?: string) => Promise<void>;
  onSignUp: (email?: string, password?: string) => Promise<void>;
  onRequestPasswordReset: (email?: string) => Promise<void>;
  onRecoverPasswordFromLink: (link?: string) => Promise<void>;
  onUpdatePassword: (password?: string) => Promise<void>;
  onSignInWithOAuth: (provider: OAuthProvider) => Promise<void>;
  identities: LinkedIdentity[];
  onLinkIdentity: (provider: OAuthProvider) => Promise<void>;
  onUnlinkIdentity: (identity: LinkedIdentity) => Promise<void>;
  cloudRestore: CloudRestore;
  readCloudVersion: (record: LocalLedgerRecord) => Promise<CloudVersion | null>;
  onKeepVersion: (record: LocalLedgerRecord, side: "device" | "cloud", cloud: CloudVersion) => void;
  onClaimLocalWorkspace: () => void;
  onSignOut: () => Promise<void>;
  meals: MealEntry[];
  onSaveMeal: (meal: MealEntry) => void;
  onDeleteMeal: (meal: MealEntry) => void;
  scans: TemporaryScan[];
  onSaveScans: (scans: TemporaryScan[]) => void;
  onUpdateScan: (scan: TemporaryScan) => void;
  uploadQueue: UploadQueueItem[];
  mediaPreviewUrls: Record<string, string>;
  onQueueUploads: (items: UploadQueueItem[], files?: File[]) => void;
  onClearUploads: (ids: string[]) => void;
  voiceCaptureMode: "a" | "b";
  setVoiceCaptureMode: Dispatch<SetStateAction<"a" | "b">>;
};

function renderRoute({
  ledgerFilter,
  onOpenLedger,
  route,
  authState,
  userId,
  authMessage,
  cloudDataOwnerMatches,
  storageStatus,
  handoffCounts,
  drafts,
  setDrafts,
  draftToEdit,
  setDraftToEdit,
  records,
  setRecords,
  setAuditEvents,
  setCloudSyncQueue,
  queueRecordBundle,
  repeats,
  cloudSyncIssues,
  onRetryCloudSyncItem,
  accounts,
  setAccounts,
  aiEntityPolicy,
  setAiEntityPolicy,
  deleteAction,
  setDeleteAction,
  negativeBalancePolicy,
  setNegativeBalancePolicy,
  customCategories,
  setCustomCategories,
  themeMode,
  onThemeModeChange,
  navigate,
  onReopenOnboarding,
  onSignIn,
  onSignUp,
  onRequestPasswordReset,
  onRecoverPasswordFromLink,
  onUpdatePassword,
  onSignInWithOAuth,
  identities,
  onLinkIdentity,
  onUnlinkIdentity,
  onClaimLocalWorkspace,
  cloudRestore,
  readCloudVersion,
  onKeepVersion,
  onSignOut,
  meals,
  onSaveMeal,
  onDeleteMeal,
  scans,
  onSaveScans,
  onUpdateScan,
  uploadQueue,
  mediaPreviewUrls,
  onQueueUploads,
  onClearUploads,
  voiceCaptureMode,
  setVoiceCaptureMode,
}: Readonly<RouteRenderContext>) {
  const draftCount = drafts.length;
  const recordCount = records.length;
  const recordOwner = authState === "signed-in" && cloudDataOwnerMatches && userId !== "local-user" ? userId : "local-user";
  // Signed in, an entry can be on its way to the cloud while it is deleted here.
  const mayBeSending = recordOwner !== "local-user";

  // A draft that is discarded or confirmed into a record no longer exists
  // locally, so its cloud-sync entry has nothing left to sync. Drop it right
  // away (the engine also drops it defensively) to keep the queue clean.
  const pruneDraftSyncItem = (draftId: string) => {
    setCloudSyncQueue((current) => current.filter((item) => item.target !== "draft" || item.targetId !== draftId));
  };

  const saveOfficialRecord = (
    draft: TransactionDraft,
    recordAccounts: LocalAccount[],
    idempotencyKey: string,
    recordId = `record-${draft.id}`,
    feeRecordId?: string,
  ): string | null => {
    const bundle = createOfficialRecordBundle(draft, recordAccounts, {
      userId: recordOwner,
      recordId,
      idempotencyKey,
      createdAt: new Date().toISOString(),
      ...(feeRecordId ? { feeRecordId } : {}),
    });

    if (!bundle) {
      return t("ledger.cannotSave");
    }

    if (negativeBalancePolicy === "reject") {
      const reason = negativeBalanceRejectionReason(draft, recordAccounts, records);
      if (reason) {
        return reason;
      }
    }

    const today = localToday();
    setRecords((current) => appendIdempotentRecords(current, { ...bundle, records: bundle.records.map((record) => record.linkedRecordId ? record : withRepeatDate(record, null, today)) }));
    setAuditEvents((current) => [...current, ...bundle.auditEvents]);
    queueRecordBundle(bundle.records);
    return null;
  };

  // A file is one action: the balance rule looks at where it ends, not at every
  // row on the way, and a refusal leaves the ledger as it was.
  const importEntries = (entries: ImportEntry[]): { imported: string[]; reason: string | null } => {
    const createdAt = new Date().toISOString();
    const today = localToday();
    const bundles = entries.flatMap(({ importId, sourceId, row }) => {
      const draft = toImportedTransactionDraft(row, importId);
      const bundle = draft && createOfficialRecordBundle(draft, accounts, {
        userId: recordOwner,
        recordId: `record-${importId}`,
        idempotencyKey: `import:${importId}`,
        createdAt,
        feeRecordId: `record-${importId}-fee`,
      });
      if (!bundle) return [];
      const [record, ...rest] = bundle.records;
      const imported = { ...record, ...repeatFromRow(row, record, records, today), ...(sourceId ? { importedFromId: sourceId } : {}) };
      return [{ importId, bundle: { ...bundle, records: [imported, ...rest] } }];
    });
    const added = bundles.flatMap(({ bundle }) => bundle.records);
    const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, [...records, ...added]) : null;
    if (reason) return { imported: [], reason };

    setRecords((current) => [...current, ...added]);
    setCustomCategories((current) => withCategoriesOf(added, current));
    setAuditEvents((current) => [...current, ...bundles.flatMap(({ bundle }) => bundle.auditEvents)]);
    queueRecordBundle(added);
    return { imported: bundles.map(({ importId }) => importId), reason: null };
  };

  // Taking back an import removes what it wrote. A record the cloud already has
  // is voided instead, so both sides agree that it no longer counts.
  const undoImport = (importIds: string[], moved: readonly EarlierStart[] = []) => {
    const ids = new Set(importIds.flatMap((id) => [`record-${id}`, `record-${id}-fee`]));
    const now = new Date().toISOString();
    const voidedResults = records
      .filter((record) => ids.has(record.id) && record.status !== "local-only" && record.recordState !== "voided")
      .map((record) => voidOfficialRecord(record, now));
    const voided = new Map(voidedResults.map((result) => [result.record.id, result.record]));
    const startResults = moved.flatMap(({ recordId, from }) => records.filter(({ id }) => id === recordId).map((record) => updateOfficialRecord(record, from, now)));
    const changed = new Map([...voided, ...startResults.map((result) => [result.record.id, result.record] as const)]);
    const removed = (id: string) => ids.has(id) && !voided.has(id);
    setRecords((current) => current.filter((record) => !removed(record.id)).map((record) => changed.get(record.id) ?? record));
    setAuditEvents((current) => [...current.filter((event) => !removed(event.targetId)), ...[...voidedResults, ...startResults].map((result) => result.auditEvent)]);
    setCloudSyncQueue((current) => enqueueRecordRemoval(current, records.filter(({ id }) => removed(id)), now, mayBeSending));
  };

  // Gives each named record its new category; a voided one keeps what it had.
  const setCategories = (categories: ReadonlyMap<string, string>) => {
    const now = new Date().toISOString();
    const results = records.flatMap((record) => {
      const category = categories.get(record.id);
      return category === undefined || record.recordState === "voided" ? [] : [updateOfficialRecord(record, { category }, now)];
    });
    const changed = new Map(results.map((result) => [result.record.id, result.record]));
    setRecords((current) => current.map((item) => changed.get(item.id) ?? item));
    setAuditEvents((current) => [...current, ...results.map((result) => result.auditEvent)]);
  };

  // Changes an entry of the ledger, unless the rule on balances forbids it.
  const updateRecord = (id: string, patch: Parameters<typeof updateOfficialRecord>[1]): string | null => {
    const record = records.find((item) => item.id === id);
    if (!record || record.recordState === "voided") {
      return null;
    }

    if (patch.amount !== undefined && !(record.kind === "adjustment" ? isNonZeroMoney : isPositiveMoney)(patch.amount, record.currency)) {
      return t("ledger.amountNotCounted", { currency: currencyMark(record.currency), precision: currencyPrecision(record.currency) });
    }

    const now = new Date().toISOString();
    // A transfer's fee is its own record, written on the same day; it
    // moves with the transfer it belongs to.
    const changed = updateOfficialRecord(record, patch, now);
    const results = [
      { ...changed, record: withRepeatDate(changed.record, record, localToday()) },
      ...(patch.localDate && patch.localDate !== record.localDate
        ? records
          .filter((item) => item.linkedRecordId === id && item.recordState !== "voided" && item.localDate === record.localDate)
          .map((item) => updateOfficialRecord(item, { localDate: patch.localDate }, now))
        : []),
    ];
    const updated = new Map(results.map((result) => [result.record.id, result.record]));
    const applied = (current: LocalLedgerRecord[]) => current.map((item) => updated.get(item.id) ?? item);
    const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, applied(records)) : null;
    if (reason) return reason;
    setRecords(applied);
    setAuditEvents((current) => [...current, ...results.map((result) => result.auditEvent)]);
    return null;
  };

  // What a sentence such as 剛剛那筆改成晚餐 asks for, once the user agreed.
  const fixRecord = (id: string, to: Fix): string | null => {
    if ("date" in to) return updateRecord(id, { localDate: to.date });
    if (!("account" in to)) return updateRecord(id, to);
    const record = records.find((item) => item.id === id);
    const account = accounts.find(({ name, currency }) => name === to.account && currency === record?.currency);
    return account ? updateRecord(id, { accountId: account.id, accountName: account.name }) : t("command.otherCurrency");
  };

  // Voids or removes a record, whichever the user chose in Settings (ADR 0007).
  const deleteRecord = (id: string, repeatStays = false) => {
    const passOn = (current: LocalLedgerRecord[]) => repeatStays ? current : returnRepeat(current, id);
    const record = records.find((item) => item.id === id);
    if (!record || record.recordState === "voided") {
      return;
    }

    if (deleteAction === "hard-delete") {
      // 真正刪除 removes the record and its bundle children (ADR 0007).
      const deleted = records.filter((item) => item.id === id || item.linkedRecordId === id);
      const deletedIds = new Set(deleted.map((item) => item.id));
      setRecords((current) => passOn(current).filter((item) => !deletedIds.has(item.id)));
      setAuditEvents((current) => current.filter((event) => !deletedIds.has(event.targetId)));
      setCloudSyncQueue((current) => enqueueRecordRemoval(current, deleted, new Date().toISOString(), mayBeSending));
      return;
    }

    // A transfer's fee was written with the transfer and goes with it, so the
    // balance does not keep paying a fee for something that never happened.
    const bundle = records.filter((item) => item.id === id || (item.linkedRecordId === id && item.recordState !== "voided"));
    const now = new Date().toISOString();
    const results = bundle.map((item) => voidOfficialRecord(item, now));
    const voided = new Map(results.map((result) => [result.record.id, result.record]));
    setRecords((current) => passOn(current).map((item) => {
      const gone = voided.get(item.id);
      // A repeat that went back to the month before must not return with this one.
      return gone ? { ...gone, recurrenceStatus: item.recurrenceStatus } : item;
    }));
    setAuditEvents((current) => [...current, ...results.map((result) => result.auditEvent)]);
  };

  // Brings back a voided record and the fee that went with it.
  const restoreRecord = (id: string): string | null => {
    const record = records.find((item) => item.id === id);
    if (record?.recordState !== "voided") return null;
    const now = new Date().toISOString();
    const results = records
      .filter((item) => item.id === id || (item.linkedRecordId === id && item.updatedAt === record.updatedAt && item.recordState === "voided"))
      .map((item) => restoreOfficialRecord(item, now));
    const restored = new Map(results.map((result) => [result.record.id, result.record]));
    const after = records.map((item) => restored.get(item.id) ?? item);
    const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, after) : null;
    if (reason) return reason;
    setRecords((current) => current.map((item) => restored.get(item.id) ?? item));
    setAuditEvents((current) => [...current, ...results.map((result) => result.auditEvent)]);
    return null;
  };

  // Money moved between the user's own accounts was written down as spent or
  // received: the entry is voided and a transfer takes its place.
  const turnIntoTransfer = (id: string, otherId: string, patch: Partial<EditableRecordFields>, transferId: string): string | null => {
    const record = records.find((item) => item.id === id);
    if (!record) return null;
    const now = new Date().toISOString();
    const edited = updateOfficialRecord(record, patch, now).record;
    const other = otherSides(edited, accounts, records).find((account) => account.id === otherId);
    const bundle = other && createOfficialRecordBundle(draftAsTransfer(edited, other, transferId, records, accounts), accounts, {
      userId: recordOwner, recordId: `record-${transferId}`, idempotencyKey: `manual:${transferId}`, createdAt: now,
    });
    if (!bundle) return t("ledger.cannotSave");
    const transfer = { ...bundle.records[0], ...sameRepeat(edited) };
    const { record: voided, auditEvent } = voidOfficialRecord(record, now);
    const applied = (current: LocalLedgerRecord[]) => [...current.map((item) => item.id === id ? voided : item), transfer];
    const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, applied(records)) : null;
    if (reason) return reason;
    setRecords(applied);
    setAuditEvents((current) => [...current, auditEvent, ...bundle.auditEvents]);
    queueRecordBundle([transfer]);
    return null;
  };
  const undoTransfer = (id: string, transferId: string): string | null => {
    const record = records.find((item) => item.id === id);
    if (record?.recordState !== "voided") return null;
    const { record: restored, auditEvent } = restoreOfficialRecord(record, new Date().toISOString());
    const back = records.filter((item) => item.id !== `record-${transferId}`).map((item) => item.id === id ? restored : item);
    const reason = negativeBalancePolicy === "reject" ? belowZeroReason(accounts, records, back) : null;
    if (reason) return reason;
    // The repeat goes back with the entry it came from, not to the month before.
    deleteRecord(`record-${transferId}`, true);
    setRecords((current) => current.map((item) => item.id === id ? restored : item));
    setAuditEvents((current) => [...current, auditEvent]);
    return null;
  };

  switch (route) {
    case "overview":
      return <OverviewPage records={records} onOpenLedger={onOpenLedger} onCreateAccount={onReopenOnboarding} onCreateRecord={() => navigate(navItemFor("capture"))} onImportStatement={() => { navigate(navItemFor("capture")); window.history.replaceState(null, "", "/capture#statement"); }} onSignIn={isSupabaseConfigured && authState !== "signed-in" ? () => navigate(navItemFor("settings")) : undefined} accountReports={calculateAccountReports(accounts, records)} closedAccountIds={new Set(accounts.filter((account) => account.closedAt).map((account) => account.id))} syncIssues={cloudSyncIssues} onRetrySyncItem={onRetryCloudSyncItem} readCloudVersion={readCloudVersion} onKeepVersion={onKeepVersion} onFixBalance={(draft) => saveOfficialRecord(draft, accounts, `balance:${draft.id}`)} onUndoFix={(id) => deleteRecord(`record-${id}`)} repeats={repeats} onUndoRepeats={(ids) => ids.forEach((id) => deleteRecord(id))} />;
    case "ledger":
      return (
        <LedgerPage
          preset={ledgerFilter}
          records={records}
          accounts={accounts}
          categories={[...new Set([...expenseCategories, ...incomeCategories, ...customCategories])]}
          drafts={drafts}
          navigate={navigate}
          deleteAction={deleteAction}
          onDiscardDraft={(id) => {
            setDrafts((current) => current.filter((draft) => draft.id !== id));
            pruneDraftSyncItem(id);
          }}
          onEditDraft={(draft) => {
            // Draft completion needs the manual ledger form, which now lives
            // on the Zone page; 新增 is the voice-capture flow.
            navigate(navItemFor("zone"));
            setDraftToEdit(draft);
          }}
          onRestoreRecord={restoreRecord}
          onRefund={(record) => {
            navigate(navItemFor("zone"));
            setDraftToEdit(refundDraftFor(record, records));
          }}
          onRecordAgain={(record, id) => saveOfficialRecord(draftAgain(record, id, localToday(), records, accounts), accounts, `manual:${id}`)}
          onUndoAgain={(id) => deleteRecord(`record-${id}`)}
          onTurnIntoTransfer={turnIntoTransfer}
          onUndoTransfer={undoTransfer}
          onConfirmDraft={(draft) => {
            if (saveOfficialRecord(draft, accounts, `draft:${draft.id}`) !== null) {
              return false;
            }

            setDrafts((current) => current.filter((item) => item.id !== draft.id));
            pruneDraftSyncItem(draft.id);
            return true;
          }}
          onSetCategories={setCategories}
          onUpdateRecord={updateRecord}
          onConvertUnresolved={(id, fields) => {
            const record = records.find((item) => item.id === id);
            if (!record) {
              return false;
            }

            const result = convertUnresolvedExpense(record, fields, accounts, new Date().toISOString());
            if (!result) {
              return false;
            }

            setRecords((current) => current.map((item) => item.id === id ? result.record : item));
            setAuditEvents((current) => [...current, result.auditEvent]);
            return true;
          }}
          onDeleteRecord={deleteRecord}
        />
      );
    case "capture":
      // 新增 is the voice-capture flow (mode A / mode B); the manual, scan,
      // meal, and attachment tools live on the Zone page.
      return (
        <VoiceCapturePage
          accounts={accounts}
          records={records}
          onOpenLedger={() => navigate(navItemFor("ledger"))}
          entityPolicy={aiEntityPolicy}
          mode={voiceCaptureMode}
          onModeChange={setVoiceCaptureMode}
          customCategories={customCategories}
          setCustomCategories={setCustomCategories}
          onAddAccount={(account) => setAccounts((current) => [...current, account])}
          onSaveRecord={(draft, extraAccounts = []) => saveOfficialRecord(draft, [...accounts, ...extraAccounts], `manual:${draft.id}`)}
          onUndoSave={(draftIds) => draftIds.forEach((id) => deleteRecord(`record-${id}`))}
          onFixRecord={fixRecord}
          onRemoveRecord={deleteRecord}
          onSaveDraft={(draft) => setDrafts((current) => [...current, draft])}
          onImport={importEntries}
          onUndoImport={undoImport}
          onMoveStart={updateRecord}
        />
      );
    case "zone":
      return (
        <CapturePage
          records={records}
          accounts={accounts}
          aiEntityPolicy={aiEntityPolicy}
          navigate={navigate}
          draftToEdit={draftToEdit}
          customCategories={customCategories}
          setCustomCategories={setCustomCategories}
          onDiscardDraft={(id) => {
            setDrafts((current) => current.filter((draft) => draft.id !== id));
            pruneDraftSyncItem(id);
          }}
          onFinishDraftEdit={() => setDraftToEdit(null)}
          onAddAccount={(account) => setAccounts((current) => [...current, account])}
          onSaveInitialFunding={(account, draft) => saveOfficialRecord(draft, [account, ...accounts], `capture:${draft.id}`) === null}
          onSaveRecord={(draft, extraAccounts = []) => saveOfficialRecord(draft, [...accounts, ...extraAccounts], `manual:${draft.id}`)}
          onUndoSave={(draftIds) => draftIds.forEach((id) => deleteRecord(`record-${id}`))}
          onFixRecord={fixRecord}
          onRemoveRecord={deleteRecord}
          onSaveDraft={(draft) => setDrafts((current) => [...current, draft])}
          meals={meals}
          onSaveMeal={onSaveMeal}
          onDeleteMeal={onDeleteMeal}
          scans={scans}
          onSaveScans={onSaveScans}
          onUpdateScan={onUpdateScan}
          uploadQueue={uploadQueue}
          mediaPreviewUrls={mediaPreviewUrls}
          onQueueUploads={onQueueUploads}
          onClearUploads={onClearUploads}
        />
      );
    case "settings":
      return (
        <SettingsPage
          accounts={accounts}
          records={records}
          entityPolicy={aiEntityPolicy}
          onEntityPolicyChange={setAiEntityPolicy}
          themeMode={themeMode}
          onThemeModeChange={onThemeModeChange}
          deleteAction={deleteAction}
          onDeleteActionChange={setDeleteAction}
          negativeBalancePolicy={negativeBalancePolicy}
          onNegativeBalancePolicyChange={setNegativeBalancePolicy}
          customCategories={customCategories}
          setCustomCategories={setCustomCategories}
          onRenameCategory={(previous, name) => setCategories(new Map(records
            .filter((record) => record.category === previous)
            .map((record) => [record.id, name])))}
          authState={authState}
          authMessage={authMessage}
          cloudDataOwnerMatches={cloudDataOwnerMatches}
          handoffCounts={handoffCounts}
          storageStatus={storageStatus}
          identities={identities}
          onFindStatements={() => {
            navigate(navItemFor("capture"));
            window.history.replaceState(null, "", "/capture#statement");
          }}
          onSignIn={onSignIn}
          onSignUp={onSignUp}
          onRequestPasswordReset={onRequestPasswordReset}
          onRecoverPasswordFromLink={onRecoverPasswordFromLink}
          onUpdatePassword={onUpdatePassword}
          onSignInWithOAuth={onSignInWithOAuth}
          onLinkIdentity={onLinkIdentity}
          onUnlinkIdentity={onUnlinkIdentity}
          onClaimLocalWorkspace={onClaimLocalWorkspace}
          cloudRestore={cloudRestore}
          onSignOut={onSignOut}
          drafts={drafts}
          onEditAccount={(account, patch) => {
            if (!patch.name) return t("capture.quickAccountNameRequired");
            if (accounts.some((item) => item.id !== account.id && item.name.toLocaleLowerCase() === patch.name.toLocaleLowerCase())) return t("capture.quickAccountDuplicate");
            setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, ...patch } : item));
            if (patch.name !== account.name) {
              const renamed = renameAccountInRecords(records, account.id, patch.name, new Date().toISOString());
              setRecords(renamed.records);
              setAuditEvents((current) => [...current, ...renamed.auditEvents]);
              setDrafts((current) => renameAccountInDrafts(current, account.name, patch.name));
              renamePendingAccount(account.name, patch.name);
            }
            return null;
          }}
          onRemoveAccount={(account) => setAccounts((current) => current.filter((item) => item.id !== account.id))}
          onAddAccount={(account) => setAccounts((current) => [...current, account])}
          onSaveInitialFunding={(account, draft) => saveOfficialRecord(draft, [account, ...accounts], `settings:${draft.id}`) === null}
          onReopenOnboarding={onReopenOnboarding}
          onImport={importEntries}
          onUndoImport={undoImport}
          onMoveStart={updateRecord}
          onDraft={({ row, importId }) => {
            const draft = toImportedTransactionDraft(row, importId);
            if (!draft) {
              return false;
            }

            setDrafts((current) => current.some((item) => item.id === draft.id) ? current : [...current, draft]);
            return true;
          }}
          onOpenLedger={() => navigate(navItemFor("ledger"))}
        />
      );
    default:
      return <NotFoundPage navigate={navigate} />;
  }
}

/** Reads one account's balance by its name, for a question about it. */
function balanceReader(accounts: LocalAccount[], records: LocalLedgerRecord[]): (name: string) => string {
  return (name) => {
    const account = calculateAccountBalances(accounts, records).find((item) => item.name === name);
    return account ? balanceText(account, account.balance, records) : t("balance.unknown");
  };
}

/** An account's balance in words that fit what it is: money, a bill, or not known yet. */
function balanceText(account: LocalAccount, balance: number, records: LocalLedgerRecord[]): string {
  const meaning = balanceMeaning(account, balance, records);
  if (meaning === "unknown") return t("balance.unknown");
  return meaning === "owed" ? t("balance.owed", { amount: formatAccountBalance(-balance, account.currency) }) : formatAccountBalance(balance, account.currency);
}

function OverviewPage({ records, onOpenLedger, onCreateAccount, onCreateRecord, onImportStatement, onSignIn, accountReports, closedAccountIds, syncIssues, onRetrySyncItem, readCloudVersion, onKeepVersion, onFixBalance, onUndoFix, repeats, onUndoRepeats }: Readonly<{
  repeats: Repeats;
  onUndoRepeats: (ids: string[]) => void;
  records: LocalLedgerRecord[];
  onOpenLedger: (filter?: LedgerPreset) => void;
  onCreateAccount: () => void;
  onCreateRecord: () => void;
  onImportStatement: () => void;
  /** Absent when there is no cloud to sign in to, or the user already is. */
  onSignIn?: () => void;
  accountReports: AccountReport[];
  closedAccountIds: ReadonlySet<string>;
  syncIssues: CloudSyncQueueItem[];
  onRetrySyncItem: (id: string) => void;
  readCloudVersion: (record: LocalLedgerRecord) => Promise<CloudVersion | null>;
  onKeepVersion: (record: LocalLedgerRecord, side: "device" | "cloud", cloud: CloudVersion) => void;
  onFixBalance: (draft: TransactionDraft) => string | null;
  onUndoFix: (draftId: string) => void;
}>) {
  const { t } = useI18n();
  const recordCount = accountReports.reduce((total, report) => total + report.recordCount, 0);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [lastFix, setLastFix] = useState<{ id: string; account: string } | null>(null);
  const checking = accountReports.find((report) => report.id === checkingId);
  const closeCheck = useCallback(() => setCheckingId(null), []);
  const [conflictId, setConflictId] = useState<string | null>(null);
  const conflicting = records.find((record) => record.id === conflictId);
  // While the cloud is out of reach everything waits for the same thing, so it is said once.
  const waiting = syncIssues.filter((item) => item.state === "retryable-error");
  const closeConflict = useCallback(() => setConflictId(null), []);
  const fixBalance = (account: AccountReport, { kind, amount }: BalanceFix): string | null => {
    const id = `balance-${crypto.randomUUID()}`;
    const facts = { account: account.name, amount, currency: account.currency };
    const opening = kind === "fund-addition" ? createInitialFundingDraft({ ...facts, date: localToday() }, id) : null;
    const reason = onFixBalance(opening ?? { ...createEmptyDraftForm(), ...facts, id, kind, reason: kind === "adjustment" ? t("balance.reason") : "" });
    if (reason === null) {
      setCheckingId(null);
      setLastFix({ id, account: account.name });
    }
    return reason;
  };

  return (
    <div className="route-stack overview-page">
      {accountReports.length === 0 ? (
        <section className="workspace-empty">
          <Banknote size={32} aria-hidden="true" />
          <h2>{t("overview.startTitle")}</h2>
          <p>{t("overview.startDetail")}</p>
          <button className="primary-action" type="button" onClick={onCreateRecord}><Plus size={18} aria-hidden="true" />{t("overview.startRecord")}</button>
          <button className="quiet-action" type="button" onClick={onImportStatement}>{t("overview.startStatement")}</button>
          <button className="quiet-action" type="button" onClick={onCreateAccount}>{t("settings.createAccount")}</button>
          {onSignIn ? <button className="quiet-action" type="button" onClick={onSignIn}>{t("overview.signInToRestore")}</button> : null}
        </section>
      ) : (
        <>
        <RepeatsDue repeats={repeats} today={localToday()} onUndo={onUndoRepeats} />
        <BackupReminder records={records} />
        <SpendingOverview
          repeating={<RepeatList records={records} today={localToday()} onOpen={(recordId) => onOpenLedger({ recordId })} />}
          records={records.filter((record) => !isOpeningBalance(record))}
          today={localToday()}
          currency={accountReports[0].currency}
          onOpenLedger={onOpenLedger}
        />
        {/* One surface per account. The balance summary and the per-account
            report used to be two stacked blocks, so each account name and
            balance was printed twice on the same screen. They are merged here,
            and every account renders the same four figures in the same order,
            so the numbers stay comparable straight down a column. */}
        <section className="account-overview" aria-label={t("overview.accountReportsAria")}>
          <h2 className="account-overview-title">{t("overview.accounts")}</h2>
          <div className="account-overview-head" aria-hidden="true">
            <span>{t("overview.accountAndCurrency")}</span>
            <span>{t("overview.balance")}</span>
            <span>{t("overview.openingBalance")}</span>
            <span>{t("overview.netSpending")}</span>
            <span>{t("overview.cashFlow")}</span>
          </div>
          <div className="account-overview-list">
            {accountReports.filter((report) => !closedAccountIds.has(report.id)).map((report) => {
              const unknown = balanceMeaning(report, report.closingBalance, records) === "unknown";
              return (
              <div className="account-overview-row" key={report.id}>
                <div className="account-overview-identity">
                  <button className="account-link" type="button" onClick={() => onOpenLedger({ accountName: report.name })}><strong>{report.name}</strong></button>
                  <span>{report.currency === "TWD" ? "" : `${report.currency} · `}{t("overview.recordCount", { count: report.recordCount })}</span>
                  <button className="quiet-action" type="button" aria-label={t(unknown ? "balance.fillFor" : "balance.checkFor", { name: report.name })} onClick={() => setCheckingId(report.id)}>{t(unknown ? "balance.fill" : "balance.check")}</button>
                </div>
                <dl className="account-overview-metrics">
                  <div><dt>{t("overview.balance")}</dt><dd>{balanceText(report, report.closingBalance, records)}</dd></div>
                  <div><dt>{t("overview.openingBalance")}</dt><dd>{formatAccountBalance(report.fundAdditionTotal, report.currency)}</dd></div>
                  <div><dt>{t("overview.netSpending")}</dt><dd>{formatAccountBalance(report.netSpendingTotal, report.currency)}</dd></div>
                  <div><dt>{t("overview.cashFlow")}</dt><dd>{formatAccountBalance(report.cashFlowTotal, report.currency)}</dd></div>
                </dl>
              </div>
              );
            })}
          </div>
          {closedAccountIds.size > 0 ? (
            <details className="closed-accounts">
              <summary>{t("overview.closedAccounts", { count: closedAccountIds.size })}</summary>
              <ul>
                {accountReports.filter((report) => closedAccountIds.has(report.id)).map((report) => (
                  <li key={report.id}>
                    <button className="account-link" type="button" onClick={() => onOpenLedger({ accountName: report.name })}>{report.name}</button>
                    <span>{formatAccountBalance(report.closingBalance, report.currency)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {lastFix ? (
            <output className="import-result">
              <span>{t("balance.fixed", { name: lastFix.account })}</span>
              <button className="quiet-action" type="button" onClick={() => { onUndoFix(lastFix.id); setLastFix(null); }}>{t("ai.undo")}</button>
            </output>
          ) : null}
          {checking ? (
            <EditorDialog title={t(balanceMeaning(checking, checking.closingBalance, records) === "unknown" ? "balance.fillFor" : "balance.checkFor", { name: checking.name })} onClose={closeCheck}>
              <BalanceCheck account={checking} meaning={balanceMeaning(checking, checking.closingBalance, records)} onFix={(fix) => fixBalance(checking, fix)} />
            </EditorDialog>
          ) : null}
          {recordCount === 0 ? (
            <p className="account-overview-empty">
              {t("overview.noRecords")}
              <button className="text-action" type="button" onClick={onCreateRecord}>{t("ledger.startRecord")}</button>
            </p>
          ) : null}
        </section>
        </>
      )}
      {syncIssues.length > 0 ? (
        <Panel title={t("overview.syncAlerts")} eyebrow={t("overview.needsAction")}>
          <div className="sync-issues" aria-label={t("overview.cloudSyncIssues")}>
            {waiting.length > 1 ? (
              <article className="sync-issue">
                <div>
                  <strong>{t("overview.waitingBackup", { count: waiting.length })}</strong>
                  <span>{waiting[0].lastError || t("status.waitingRetry")}</span>
                </div>
                <button className="text-action" type="button" onClick={() => waiting.forEach((item) => onRetrySyncItem(item.id))}>{t("status.retrySync")}</button>
              </article>
            ) : null}
            {(waiting.length > 1 ? syncIssues.filter((item) => !waiting.includes(item)) : syncIssues).map((item) => {
              const itemRecord = item.target === "record" ? records.find((record) => record.id === item.targetId) : undefined;
              const targetLabel = itemRecord ? recordTitle(itemRecord) : syncTargetLabel(item.target);

              return (
                <article className="sync-issue" key={item.id}>
                  <div>
                    <strong>{targetLabel}</strong>
                    <span>{item.state === "conflict" ? t("status.conflictReview") : item.lastError || t("status.waitingRetry")}</span>
                  </div>
                  {item.state === "conflict" ? (
                    <button className="text-action" type="button" onClick={() => setConflictId(item.targetId)}>{t("conflict.open")}</button>
                  ) : (
                    <button className="text-action" type="button" onClick={() => onRetrySyncItem(item.id)}>{t("status.retrySync")}</button>
                  )}
                </article>
              );
            })}
          </div>
        </Panel>
      ) : null}
      {conflicting ? (
        <EditorDialog title={t("conflict.title")} onClose={closeConflict}>
          <ConflictChoice
            record={conflicting}
            readCloud={readCloudVersion}
            onKeep={(side, cloud) => {
              onKeepVersion(conflicting, side, cloud);
              closeConflict();
            }}
          />
        </EditorDialog>
      ) : null}
    </div>
  );
}

// --- Ledger filter & sort (明細篩選) ---
// The confirmed list is grouped by type family (支出 / 收入 / 轉帳 / 調整),
// filtered by account (chips), category, merchant/source, and free-text
// search, and sorted by date, amount, merchant, or category.

type LedgerFilterSort =
  | "date-desc"
  | "date-asc"
  | "amount-desc"
  | "amount-asc"
  | "merchant-asc"
  | "merchant-desc"
  | "category-asc"
  | "category-desc";

export type LedgerPreset = { month?: string; category?: string; accountName?: string; /** Opens this entry's editor. */ recordId?: string };

type LedgerFilters = {
  month: string | null;
  query: string;
  accountName: string | null;
  category: string | null;
  merchant: string | null;
  sort: LedgerFilterSort;
};

// A transfer belongs to both of its accounts, or the money that came in would
// be missing from the list of the account it came to.
function accountsOf(record: LocalLedgerRecord): string[] {
  return record.kind === "transfer" ? [record.accountName, record.transferAccountName] : [record.accountName];
}

const defaultLedgerFilters: LedgerFilters = {
  month: null,
  query: "",
  accountName: null,
  category: null,
  merchant: null,
  sort: "date-desc",
};

const ledgerSortOptions: ReadonlyArray<{ sort: LedgerFilterSort; labelKey: string }> = [
  { sort: "date-desc", labelKey: "ledger.sortDateNewest" },
  { sort: "date-asc", labelKey: "ledger.sortDateOldest" },
  { sort: "amount-desc", labelKey: "ledger.sortAmountDesc" },
  { sort: "amount-asc", labelKey: "ledger.sortAmountAsc" },
  { sort: "merchant-asc", labelKey: "ledger.sortMerchantAsc" },
  { sort: "merchant-desc", labelKey: "ledger.sortMerchantDesc" },
  { sort: "category-asc", labelKey: "ledger.sortCategoryAsc" },
  { sort: "category-desc", labelKey: "ledger.sortCategoryDesc" },
];

function compareLedgerRecords(a: LocalLedgerRecord, b: LocalLedgerRecord, sort: LedgerFilterSort): number {
  const byName = (record: LocalLedgerRecord) => record.counterparty || record.reason || record.itemName || "";
  const byCategory = (record: LocalLedgerRecord) => record.category || record.reason || "";
  switch (sort) {
    case "date-desc":
      return ledgerDateKey(b).localeCompare(ledgerDateKey(a)) || b.createdAt.localeCompare(a.createdAt);
    case "date-asc":
      return ledgerDateKey(a).localeCompare(ledgerDateKey(b)) || a.createdAt.localeCompare(b.createdAt);
    case "amount-desc":
      return (Number(b.amount) || 0) - (Number(a.amount) || 0);
    case "amount-asc":
      return (Number(a.amount) || 0) - (Number(b.amount) || 0);
    case "merchant-asc":
      return byName(a).localeCompare(byName(b), "zh-Hant");
    case "merchant-desc":
      return byName(b).localeCompare(byName(a), "zh-Hant");
    case "category-asc":
      return byCategory(a).localeCompare(byCategory(b), "zh-Hant");
    case "category-desc":
      return byCategory(b).localeCompare(byCategory(a), "zh-Hant");
  }
}

type LedgerFilterDropdownItem = {
  id: string;
  name: string;
  count?: number;
};

// Popover select for category / merchant / sort: a button that opens a
// searchable option list and closes on an outside tap (same pattern as the
// per-record overflow menu).
function LedgerFilterDropdown({
  label,
  ariaLabel,
  value,
  items,
  onChange,
  searchable = true,
  showCount = true,
  clearable = true,
  selectedId = value,
}: Readonly<{
  label: string;
  ariaLabel: string;
  value: string | null;
  items: LedgerFilterDropdownItem[];
  onChange: (id: string | null) => void;
  searchable?: boolean;
  showCount?: boolean;
  // Offers 全部, which takes the filter off. A sort order has no such state.
  clearable?: boolean;
  // The chosen option, when it is not the text shown on the button.
  selectedId?: string | null;
}>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();
  const visible = normalizedQuery
    ? items.filter((item) => item.name.toLowerCase().includes(normalizedQuery))
    : items;

  return (
    <div className="ledger-select" ref={rootRef}>
      <button
        type="button"
        className={`filter-button ${value ? "active" : ""}`}
        aria-label={value ? `${label}: ${value}` : label}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="filter-button-label">{label}</span>
        {value ? <strong className="filter-button-value">{value}</strong> : null}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <div className="filter-popover" role="listbox" aria-label={ariaLabel}>
          {searchable ? (
            <input
              className="filter-popover-search"
              type="search"
              value={query}
              placeholder={t("ledger.filterSearchPlaceholder")}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          {clearable ? (
            <button
              type="button"
              role="option"
              aria-selected={selectedId === null}
              className={selectedId === null ? "selected" : ""}
              onClick={() => { onChange(null); setOpen(false); setQuery(""); }}
            >
              <span>{t("ledger.filterAll")}</span>
            </button>
          ) : null}
          {visible.map((item) => (
            <button
              type="button"
              role="option"
              aria-selected={selectedId === item.id}
              className={selectedId === item.id ? "selected" : ""}
              key={item.id}
              onClick={() => { onChange(item.id); setOpen(false); setQuery(""); }}
            >
              <span className="filter-option-name">{item.name}</span>
              {showCount && item.count !== undefined ? (
                <span className="filter-option-count">{t("ledger.sectionCount", { count: item.count })}</span>
              ) : null}
            </button>
          ))}
          {visible.length === 0 ? <p className="filter-popover-empty">{t("ledger.filterNoMatch")}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function LedgerFilterBar({
  monthOptions,
  accountOptions,
  categoryOptions,
  merchantOptions,
  filters,
  onChange,
  onSelect,
}: Readonly<{
  onSelect?: () => void;
  monthOptions: LedgerFilterDropdownItem[];
  accountOptions: LedgerFilterDropdownItem[];
  categoryOptions: LedgerFilterDropdownItem[];
  merchantOptions: LedgerFilterDropdownItem[];
  filters: LedgerFilters;
  onChange: (filters: LedgerFilters) => void;
}>) {
  const { t } = useI18n();
  const hasActiveFilters = Boolean(
    filters.query.trim() || filters.month || filters.accountName || filters.category || filters.merchant,
  );
  const selectedSort = ledgerSortOptions.find((option) => option.sort === filters.sort) ?? ledgerSortOptions[0];
  return (
    <div className="ledger-filter-bar" aria-label={t("ledger.filtersAria")} role="group">
      <div className="ledger-filter-row">
        <div className="ledger-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label={t("ledger.searchAria")}
            placeholder={t("ledger.searchPlaceholder")}
            value={filters.query}
            onChange={(event) => onChange({ ...filters, query: event.target.value })}
          />
        </div>
        {hasActiveFilters ? (
          <button type="button" className="filter-clear" onClick={() => onChange(defaultLedgerFilters)}>
            <X size={14} aria-hidden="true" />
            {t("ledger.clearFilters")}
          </button>
        ) : null}
        {onSelect ? <button type="button" className="filter-clear" onClick={onSelect}>{t("ledger.select")}</button> : null}
      </div>
      <div className="ledger-filter-row">
        <LedgerFilterDropdown
          label={t("ledger.filterMonth")}
          ariaLabel={t("ledger.filterMonth")}
          value={monthOptions.find((option) => option.id === filters.month)?.name ?? null}
          items={monthOptions}
          selectedId={filters.month ?? undefined}
          searchable={false}
          onChange={(month) => onChange({ ...filters, month })}
        />
        <LedgerFilterDropdown
          label={t("ledger.filterAccount")}
          ariaLabel={t("ledger.filterAccount")}
          value={filters.accountName}
          items={accountOptions}
          onChange={(accountName) => onChange({ ...filters, accountName })}
        />
        <LedgerFilterDropdown
          label={t("ledger.filterCategory")}
          ariaLabel={t("ledger.filterCategory")}
          value={filters.category}
          items={categoryOptions}
          onChange={(category) => onChange({ ...filters, category })}
        />
        <LedgerFilterDropdown
          label={t("ledger.filterMerchant")}
          ariaLabel={t("ledger.filterMerchant")}
          value={filters.merchant}
          items={merchantOptions}
          onChange={(merchant) => onChange({ ...filters, merchant })}
        />
        <LedgerFilterDropdown
          label={t("ledger.sort")}
          ariaLabel={t("ledger.sort")}
          value={selectedSort.sort === defaultLedgerFilters.sort ? null : t(selectedSort.labelKey)}
          items={ledgerSortOptions.map((option) => ({ id: option.sort, name: t(option.labelKey) }))}
          searchable={false}
          showCount={false}
          clearable={false}
          selectedId={filters.sort}
          onChange={(sort) => { if (sort) onChange({ ...filters, sort: sort as LedgerFilterSort }); }}
        />
      </div>
    </div>
  );
}

function LedgerPage({
  records,
  accounts,
  categories,
  drafts,
  navigate,
  onDiscardDraft,
  onEditDraft,
  onConfirmDraft,
  onUpdateRecord,
  onConvertUnresolved,
  onDeleteRecord,
  onRestoreRecord,
  onRefund,
  onRecordAgain,
  onTurnIntoTransfer,
  onUndoTransfer,
  onUndoAgain,
  onSetCategories,
  deleteAction,
  preset,
}: Readonly<{
  preset: LedgerPreset | null;
  records: LocalLedgerRecord[];
  accounts: LocalAccount[];
  categories: readonly string[];
  drafts: TransactionDraft[];
  navigate: (item: NavItem) => void;
  onDiscardDraft: (id: string) => void;
  onEditDraft: (draft: TransactionDraft) => void;
  onConfirmDraft: (draft: TransactionDraft) => boolean;
  // Returns why the change cannot be saved, or null once it is.
  onUpdateRecord: (id: string, patch: Partial<EditableRecordFields>) => string | null;
  onConvertUnresolved: (id: string, fields: UnresolvedExpenseConversion) => boolean;
  onDeleteRecord: (id: string) => void;
  onRestoreRecord: (id: string) => string | null;
  onRefund: (record: LocalLedgerRecord) => void;
  // Returns why the entry cannot be recorded again, or null once it is.
  onRecordAgain: (record: LocalLedgerRecord, id: string) => string | null;
  onTurnIntoTransfer: (id: string, otherId: string, patch: Partial<EditableRecordFields>, transferId: string) => string | null;
  onUndoTransfer: (id: string, transferId: string) => string | null;
  onUndoAgain: (id: string) => void;
  // The new category of each record named by its id.
  onSetCategories: (categories: ReadonlyMap<string, string>) => void;
  deleteAction: DeleteAction;
}>) {
  const { t } = useI18n();
  const draftCount = drafts.length;
  const [editingRecordId, setEditingRecordId] = useState<string | null>(preset?.recordId ?? null);
  const [editingUnresolvedId, setEditingUnresolvedId] = useState<string | null>(null);
  const [deleteConfirmRecordId, setDeleteConfirmRecordId] = useState<string | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const editingRecord = editingRecordId ? records.find((item) => item.id === editingRecordId) ?? null : null;
  const editingUnresolved = editingUnresolvedId ? records.find((item) => item.id === editingUnresolvedId) ?? null : null;
  const deleteConfirmRecord = deleteConfirmRecordId ? records.find((item) => item.id === deleteConfirmRecordId) ?? null : null;
  const hardDelete = deleteAction === "hard-delete";
  // The record just voided, for 復原 right where the user is looking.
  const [lastVoidedId, setLastVoidedId] = useState<string | null>(null);
  const [restoreProblem, setRestoreProblem] = useState<string | null>(null);
  // The entries just given a category together, and what each had before.
  const [recategorized, setRecategorized] = useState<{ category: string; count: number; before: ReadonlyMap<string, string> } | null>(null);
  const setCategoryOf = (ids: readonly string[], category: string) => {
    const chosen = new Set(ids);
    const changing = records.filter((record) => chosen.has(record.id) && record.category !== category);
    onSetCategories(new Map(changing.map((record) => [record.id, category])));
    setRecategorized({ category, count: ids.length, before: new Map(changing.map((record) => [record.id, record.category])) });
    setLastVoidedId(null);
    setRestoreProblem(null);
    setAgain(null);
    setTurned(null);
  };
  const undoCategories = ({ category, before }: NonNullable<typeof recategorized>) => {
    // An entry changed again since then keeps the later choice.
    onSetCategories(new Map(records.flatMap((record) => {
      const old = before.get(record.id);
      return old !== undefined && record.category === category ? [[record.id, old] as const] : [];
    })));
    setRecategorized(null);
  };
  const [again, setAgain] = useState<{ id: string; name: string } | null>(null);
  const recordAgain = (record: LocalLedgerRecord): string | null => {
    const id = `again-${crypto.randomUUID()}`;
    const reason = onRecordAgain(record, id);
    if (reason !== null) return reason;
    setEditingRecordId(null);
    setAgain({ id, name: recordTitle(record) });
    setLastVoidedId(null);
    setRestoreProblem(null);
    setRecategorized(null);
    setTurned(null);
    return null;
  };
  // The entry that just became a transfer, and the transfer that took its place.
  const [turned, setTurned] = useState<{ id: string; transferId: string; name: string; from: string; to: string } | null>(null);
  const turnIntoTransfer = (record: LocalLedgerRecord, other: LocalAccount, patch: Partial<EditableRecordFields>): string | null => {
    const transferId = `transfer-${crypto.randomUUID()}`;
    const reason = onTurnIntoTransfer(record.id, other.id, patch, transferId);
    if (reason !== null) return reason;
    const own = patch.accountName ?? record.accountName;
    setEditingRecordId(null);
    setAgain(null);
    setLastVoidedId(null);
    setRestoreProblem(null);
    setRecategorized(null);
    setTurned({ id: record.id, transferId, name: recordTitle(record), ...(record.kind === "income" ? { from: other.name, to: own } : { from: own, to: other.name }) });
    return null;
  };
  const lastVoided = records.find((item) => item.id === lastVoidedId && item.recordState === "voided");
  const deleteNow = (id: string) => {
    onDeleteRecord(id);
    setLastVoidedId(id);
    setRestoreProblem(null);
    setRecategorized(null);
    setAgain(null);
    setTurned(null);
  };
  const restore = (id: string) => {
    setRestoreProblem(onRestoreRecord(id));
    setLastVoidedId(null);
  };
  return (
    <div className="route-stack ledger-page">
      <LedgerRecordsView
        records={records}
        drafts={drafts}
        draftCount={draftCount}
        draftMessage={draftMessage}
        navigate={navigate}
        onEditDraft={onEditDraft}
        onConfirmDraft={onConfirmDraft}
        onDiscardDraft={onDiscardDraft}
        onBeginEditRecord={setEditingRecordId}
        onReportDraftMessage={setDraftMessage}
        onRestore={restore}
        categories={categories}
        onSetCategory={setCategoryOf}
        preset={preset}
      />
      {recategorized ? (
        <output className="undo-toast">
          <span>{t("ledger.categoryApplied", { count: recategorized.count, category: recategorized.category })}</span>
          {recategorized.before.size > 0 ? <button className="quiet-action" type="button" onClick={() => undoCategories(recategorized)}>{t("ai.undo")}</button> : null}
          <button className="icon-button" type="button" aria-label={t("common.close")} onClick={() => setRecategorized(null)}><X size={18} aria-hidden="true" /></button>
        </output>
      ) : null}
      {again ? (
        <output className="undo-toast">
          <span>{t("ledger.recordedAgain", { name: again.name })}<BudgetNote records={records} /></span>
          <button className="quiet-action" type="button" onClick={() => { onUndoAgain(again.id); setAgain(null); }}>{t("ai.undo")}</button>
          <button className="icon-button" type="button" aria-label={t("common.close")} onClick={() => setAgain(null)}><X size={18} aria-hidden="true" /></button>
        </output>
      ) : null}
      {turned ? (
        <output className="undo-toast">
          <span>{t("ledger.turnedIntoTransfer", { name: turned.name, from: turned.from, to: turned.to })}</span>
          <button className="quiet-action" type="button" onClick={() => { setRestoreProblem(onUndoTransfer(turned.id, turned.transferId)); setTurned(null); }}>{t("ai.undo")}</button>
          <button className="icon-button" type="button" aria-label={t("common.close")} onClick={() => setTurned(null)}><X size={18} aria-hidden="true" /></button>
        </output>
      ) : null}
      {lastVoided || restoreProblem ? (
        <output className="undo-toast">
          <span>{restoreProblem ?? t("ledger.voidedMessage", { name: lastVoided ? recordTitle(lastVoided) : "" })}</span>
          {lastVoided ? <button className="quiet-action" type="button" onClick={() => restore(lastVoided.id)}>{t("ai.undo")}</button> : null}
          <button className="icon-button" type="button" aria-label={t("common.close")} onClick={() => { setLastVoidedId(null); setRestoreProblem(null); }}><X size={18} aria-hidden="true" /></button>
        </output>
      ) : null}
      {editingRecord ? (
        <EditorDialog
          title={t("ledger.editRecordTitle", { name: recordTitle(editingRecord) })}
          onClose={() => setEditingRecordId(null)}
        >
          <RefundNote record={editingRecord} records={records} />
          <RecordEditor
            record={editingRecord}
            accounts={accounts}
            categories={categories}
            deleteLabel={hardDelete ? t("ledger.delete") : t("ledger.void")}
            onDelete={() => {
              setEditingRecordId(null);
              // Voiding can be taken back, so it asks nothing; removing asks first.
              if (hardDelete) setDeleteConfirmRecordId(editingRecord.id);
              else deleteNow(editingRecord.id);
            }}
            onCancel={() => setEditingRecordId(null)}
            onSave={(patch) => {
              const reason = onUpdateRecord(editingRecord.id, patch);
              if (reason === null) setEditingRecordId(null);
              return reason;
            }}
            onCompleteDetails={() => {
              setEditingRecordId(null);
              setEditingUnresolvedId(editingRecord.id);
            }}
            onUpdate={(patch) => onUpdateRecord(editingRecord.id, patch)}
            onRefund={editingRecord.kind === "expense" ? () => onRefund(editingRecord) : undefined}
            onAgain={canRepeat(editingRecord) && !accounts.find((account) => account.id === editingRecord.accountId)?.closedAt ? () => recordAgain(editingRecord) : undefined}
            otherSides={otherSides(editingRecord, accounts, records)}
            onTransfer={(other, patch) => turnIntoTransfer(editingRecord, other, patch)}
          />
        </EditorDialog>
      ) : null}
      {editingUnresolved ? (
        <EditorDialog
          title={t("ledger.completeEditorTitle", { name: recordDisplayName(editingUnresolved) })}
          onClose={() => setEditingUnresolvedId(null)}
        >
          <UnresolvedExpenseEditor
            record={editingUnresolved}
            onCancel={() => setEditingUnresolvedId(null)}
            onConvert={(fields) => {
              const converted = onConvertUnresolved(editingUnresolved.id, fields);
              if (converted) setEditingUnresolvedId(null);
              return converted;
            }}
          />
          <div className="record-dialog-actions">
            <button className="quiet-action" type="button" onClick={() => {
              setEditingUnresolvedId(null);
              setEditingRecordId(editingUnresolved.id);
            }}>
              {t("ledger.backToEdit")}
            </button>
          </div>
        </EditorDialog>
      ) : null}
      {deleteConfirmRecord ? (
        <ConfirmActionDialog
          title={t("ledger.delete")}
          message={t("ledger.deleteConfirm")}
          onCancel={() => setDeleteConfirmRecordId(null)}
          onConfirm={() => {
            deleteNow(deleteConfirmRecord.id);
            setDeleteConfirmRecordId(null);
          }}
        />
      ) : null}
    </div>
  );
}

function LedgerRecordsView({
  records,
  drafts,
  draftCount,
  draftMessage,
  navigate,
  onEditDraft,
  onConfirmDraft,
  onDiscardDraft,
  onBeginEditRecord,
  onReportDraftMessage,
  onRestore,
  categories,
  onSetCategory,
  preset,
}: Readonly<{
  categories: readonly string[];
  onSetCategory: (ids: readonly string[], category: string) => void;
  preset: LedgerPreset | null;
  records: LocalLedgerRecord[];
  drafts: TransactionDraft[];
  draftCount: number;
  draftMessage: string;
  navigate: (item: NavItem) => void;
  onEditDraft: (draft: TransactionDraft) => void;
  onConfirmDraft: (draft: TransactionDraft) => boolean;
  onDiscardDraft: (id: string) => void;
  onBeginEditRecord: (id: string) => void;
  onReportDraftMessage: (message: string) => void;
  onRestore: (id: string) => void;
}>) {
  const { t } = useI18n();
  const [filters, setFilters] = useState<LedgerFilters>(() => ({ ...defaultLedgerFilters, month: preset?.month || null, category: preset?.category || null, accountName: preset?.accountName ?? null }));
  const ledgerEntries = records.filter((record) => !isOpeningBalance(record));

  const buildOptions = useCallback((pick: (record: LocalLedgerRecord) => string | string[] | null) => {
    const counts = new Map<string, number>();
    for (const record of ledgerEntries) {
      if (record.recordState === "voided") continue;
      for (const name of [pick(record) ?? []].flat()) {
        if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "zh-Hant"))
      .map(([name, count]) => ({ id: name, name, count }));
  }, [ledgerEntries]);

  const monthOptions = useMemo(
    () => buildOptions((record) => ledgerDateKey(record).slice(0, 7) || null)
      .sort((a, b) => b.id.localeCompare(a.id))
      .map((option) => ({ ...option, name: friendlyMonth(option.id, localToday()) })),
    [buildOptions],
  );
  const accountOptions = useMemo(() => buildOptions(accountsOf), [buildOptions]);
  const categoryOptions = useMemo(
    () => buildOptions((record) => record.category.trim() || null),
    [buildOptions],
  );
  const merchantOptions = useMemo(
    () => buildOptions((record) => (record.counterpartyMissing ? null : record.counterparty.trim() || null)),
    [buildOptions],
  );

  const matchingRecords = useMemo(() => {
    let list = ledgerEntries;
    if (filters.month) list = list.filter((record) => ledgerDateKey(record).startsWith(filters.month ?? ""));
    if (filters.accountName) list = list.filter((record) => accountsOf(record).includes(filters.accountName ?? ""));
    if (filters.category) list = list.filter((record) => record.category === filters.category);
    if (filters.merchant) list = list.filter((record) => record.counterparty === filters.merchant);
    return searchRecords(list, filters.query, localToday()).sort((a, b) => compareLedgerRecords(a, b, filters.sort));
  }, [filters, ledgerEntries]);
  const visibleRecords = matchingRecords.filter((record) => record.recordState !== "voided");
  // A fee voided with its transfer comes back with it, so only the transfer is listed.
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const selectable = visibleRecords.filter(takesCategory);
  // Only what the page shows is ever changed, so an entry filtered out drops out.
  const chosen = selectable.filter((record) => selected?.has(record.id)).map((record) => record.id);
  const voidedIds = new Set(ledgerEntries.filter((record) => record.recordState === "voided").map((record) => record.id));
  const voidedRecords = matchingRecords.filter((record) => voidedIds.has(record.id) && !voidedIds.has(record.linkedRecordId ?? ""));
  const isFiltered = Boolean(filters.query.trim() || filters.month || filters.accountName || filters.category || filters.merchant);

  return (
    <>
      {draftCount > 0 ? (
        <section className="draft-list" aria-label={t("draft.pendingListAria")}>
          <div className="draft-list-heading">
            <div>
              <p className="eyebrow">{t("draft.queueEyebrow")}</p>
              <h2>{t("draft.pendingHeading")}</h2>
            </div>
            <span>{t("draft.localDraftCount", { count: draftCount })}</span>
          </div>
          {drafts.map((draft) => (
            <LedgerDraftCard
              key={draft.id}
              draft={draft}
              onEditDraft={onEditDraft}
              onConfirmDraft={onConfirmDraft}
              onDiscardDraft={onDiscardDraft}
              onReportDraftMessage={onReportDraftMessage}
            />
          ))}
        </section>
      ) : null}
      {draftMessage ? <p className="inline-message" aria-live="polite">{draftMessage}</p> : null}
      {ledgerEntries.length > 0 ? (
        <section className="ledger-history" aria-label={t("draft.confirmedListAria")}>
          <LedgerFilterBar
            monthOptions={monthOptions}
            accountOptions={accountOptions}
            categoryOptions={categoryOptions}
            merchantOptions={merchantOptions}
            filters={filters}
            onChange={setFilters}
            onSelect={selectable.length > 1 && !selected ? () => setSelected(new Set()) : undefined}
          />
          {visibleRecords.length === 0 ? (
            <p className="table-empty">{isFiltered ? t("ledger.filterEmpty") : t("draft.emptyConfirmed")}</p>
          ) : null}
          {isFiltered && visibleRecords.length > 0 ? (
            <output className="ledger-result"><strong>{t("ledger.filterResult", { count: visibleRecords.length })}</strong><span><FlowSummary records={visibleRecords} /></span></output>
          ) : null}
          <LedgerRecordList
            records={visibleRecords}
            today={localToday()}
            byDay={filters.sort === "date-desc" || filters.sort === "date-asc"}
            onEdit={onBeginEditRecord}
            showOnlyMonth={!isFiltered}
            selected={selected}
            onToggle={(id) => setSelected((current) => {
              const next = new Set(current);
              if (!next.delete(id)) next.add(id);
              return next;
            })}
          />
          {selected ? (
            <SelectionBar
              count={chosen.length}
              total={selectable.length}
              categories={categories}
              onSelectAll={() => setSelected(new Set(selectable.map((record) => record.id)))}
              onApply={(category) => {
                onSetCategory(chosen, category);
                setSelected(null);
              }}
              onCancel={() => setSelected(null)}
            />
          ) : null}
          <VoidedRecords records={voidedRecords} today={localToday()} onRestore={onRestore} />
        </section>
      ) : null}
      {ledgerEntries.length === 0 ? <section className="workspace-empty"><ReceiptText size={32} aria-hidden="true" /><p>{t("draft.emptyConfirmed")}</p><button className="primary-action" type="button" onClick={() => navigate(navItemFor("capture"))}><Plus size={18} aria-hidden="true" />{t("ledger.startRecord")}</button></section> : null}
    </>
  );
}

function LedgerDraftCard({ draft, onEditDraft, onConfirmDraft, onDiscardDraft, onReportDraftMessage }: Readonly<{
  draft: TransactionDraft;
  onEditDraft: (draft: TransactionDraft) => void;
  onConfirmDraft: (draft: TransactionDraft) => boolean;
  onDiscardDraft: (id: string) => void;
  onReportDraftMessage: (message: string) => void;
}>) {
  const { t } = useI18n();
  return (
    <article className="draft-card">
      <div>
        <strong>{draftDisplayName(draft)}</strong>
        <span>
          {draft.date} · {draft.account}
          {draft.kind === "transfer" ? ` · ${t("draft.transferSuffix", { target: draft.transferAccount })}` : ` · ${draft.category}`}
        </span>
      </div>
      <div className="draft-amount">
        <strong>
          {formatAmountString(draft.amount, draft.currency)}
        </strong>
        <span>{kindLabel(draft.kind)}</span>
      </div>
      <div className="record-actions">
        <button className="secondary-action" type="button" onClick={() => onEditDraft(draft)}>
          {t("draft.editOnAddPage")}
        </button>
        <button
          className="primary-action"
          type="button"
          onClick={() => onReportDraftMessage(onConfirmDraft(draft) ? t("draft.confirmedMessage") : t("draft.incompleteMessage"))}
        >
          {t("draft.confirmWrite")}
        </button>
        <button className="text-action danger-action" type="button" onClick={() => onDiscardDraft(draft.id)}>
          {t("draft.discard")}
        </button>
      </div>
    </article>
  );
}

function UnresolvedExpenseEditor({
  record,
  onCancel,
  onConvert,
}: Readonly<{
  record: LocalLedgerRecord;
  onCancel: () => void;
  onConvert: (fields: UnresolvedExpenseConversion) => boolean;
}>) {
  const [localDate, setLocalDate] = useState(record.localDate || record.periodStart);
  const [category, setCategory] = useState(record.category);
  const [counterparty, setCounterparty] = useState(record.counterpartyMissing ? "" : record.counterparty);
  const [itemName, setItemName] = useState(record.itemNameMissing ? "" : record.itemName);
  const [error, setError] = useState("");
  const { t } = useI18n();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const converted = onConvert({
      localDate,
      category,
      counterparty,
      itemName,
    });

    if (!converted) {
      setError(t("ledger.convertError"));
    }
  };

  return (
    <form className="record-editor" aria-label={t("ledger.completeEditorTitle", { name: recordDisplayName(record) })} onSubmit={handleSubmit}>
      <div className="record-editor-fields">
        <label>
          <span>{t("field.date")}</span>
          <input required type="date" value={localDate} onChange={(event) => setLocalDate(event.target.value)} />
        </label>
        <label>
          <span>{t("field.category")}</span>
          <input required value={category} onChange={(event) => setCategory(event.target.value)} />
        </label>
        <div className="form-field">
          <label htmlFor={`unresolved-merchant-${record.id}`}>{t("field.merchant")}</label>
          <input id={`unresolved-merchant-${record.id}`} placeholder={t("capture.optional")} value={counterparty} onChange={(event) => setCounterparty(event.target.value)} />
        </div>
        <div className="form-field">
          <label htmlFor={`unresolved-item-${record.id}`}>{t("field.itemName")}</label>
          <input id={`unresolved-item-${record.id}`} placeholder={t("capture.optional")} value={itemName} onChange={(event) => setItemName(event.target.value)} />
        </div>
        {error ? <p className="form-error full-span" role="alert">{error}</p> : null}
      </div>
      <div className="record-editor-footer full-span">
        <div className="record-editor-actions">
          <button className="primary-action" type="submit">{t("ledger.convertToExpense")}</button>
          <button className="quiet-action" type="button" onClick={onCancel}>{t("ledger.cancel")}</button>
        </div>
      </div>
    </form>
  );
}

// Delete / void confirmation as a proper dialog instead of a cramped inline box.
function ConfirmActionDialog({ title, message, onConfirm, onCancel }: Readonly<{
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}>) {
  const { t } = useI18n();
  return (
    <EditorDialog title={title} onClose={onCancel}>
      <p className="confirm-dialog-message">{message}</p>
      <div className="confirm-dialog-actions">
        <button className="danger-action" type="button" onClick={onConfirm}>{t("common.confirm")}</button>
        <button className="quiet-action" type="button" onClick={onCancel}>{t("common.cancel")}</button>
      </div>
    </EditorDialog>
  );
}

// Floating editor overlay: the record list stays put while the editor opens
// on top (no push-down reflow), with Esc / backdrop click / ✕ to close.
function EditorDialog({ title, onClose, children }: Readonly<{ title: string; onClose: () => void; children: ReactNode }>) {
  const { t } = useI18n();
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    // Lock both body and html so no viewport scrollbar can ever appear while
    // the dialog is open (body overflow alone does not hide the html one).
    const previousOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, [onClose]);

  return (
    <div className="editor-backdrop" onClick={onClose}>
      <div className="editor-panel" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="editor-panel-header">
          <strong>{title}</strong>
          <button type="button" className="icon-action" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="editor-panel-body">{children}</div>
      </div>
    </div>
  );
}

/** What a refund gave back, or what an expense already got back. */
function RefundNote({ record, records }: Readonly<{ record: LocalLedgerRecord; records: LocalLedgerRecord[] }>) {
  const { t } = useI18n();
  const today = localToday();
  const facts = (other: LocalLedgerRecord) => ({ name: recordTitle(other), date: friendlyDate(other.localDate, today), amount: formatAmountString(other.amount, other.currency) });
  const lines = record.kind === "refund"
    ? records.filter((other) => refundedIds(record).includes(other.id)).map((other) => ({ id: other.id, text: t("ledger.refundOf", facts(other)) }))
    : records
      .filter((other) => other.kind === "refund" && other.recordState !== "voided" && refundedIds(other).includes(record.id))
      .map((other) => ({ id: other.id, text: t("ledger.refundedBy", facts(other)) }));
  return lines.map((line) => <p className="field-help" key={line.id}>{line.text}</p>);
}

function RecordEditor({
  record,
  accounts,
  categories,
  deleteLabel,
  onDelete,
  onSave,
  onCancel,
  onCompleteDetails,
  onUpdate,
  onRefund,
  onAgain,
  otherSides: transferChoices = [],
  onTransfer,
}: Readonly<{
  record: LocalLedgerRecord;
  accounts: LocalAccount[];
  categories: readonly string[];
  deleteLabel: string;
  onDelete: () => void;
  onSave: (patch: Partial<EditableRecordFields>) => string | null;
  onCancel: () => void;
  onCompleteDetails?: () => void;
  onUpdate?: (patch: Partial<EditableRecordFields>) => void;
  onRefund?: () => void;
  // Returns why it cannot be recorded again, or null once it is.
  onAgain?: () => string | null;
  // The accounts it could have moved money to or from, and what makes it a transfer.
  otherSides?: LocalAccount[];
  onTransfer?: (other: LocalAccount, patch: Partial<EditableRecordFields>) => string | null;
}>) {
  const [amount, setAmount] = useState(record.amount);
  const [category, setCategory] = useState(record.category);
  const [counterparty, setCounterparty] = useState(record.counterpartyMissing ? "" : record.counterparty);
  const [itemName, setItemName] = useState(record.itemNameMissing ? "" : record.itemName);
  const [reason, setReason] = useState(record.reason);
  const [note, setNote] = useState(record.note);
  const [localDate, setLocalDate] = useState(record.localDate);
  const [accountId, setAccountId] = useState(record.accountId);
  const [problem, setProblem] = useState<string | null>(null);
  const [recurrenceChoice, setRecurrenceChoice] = useState<RecurrenceChoice>(record.recurrenceChoice);
  const [recurrenceAmountMode, setRecurrenceAmountMode] = useState<RecurrenceAmountMode>(record.recurrenceAmountMode);
  const [repeatEvery, setRepeatEvery] = useState<RepeatEvery>(record.repeatEvery ?? "month");
  const { t } = useI18n();
  // The amount stays in the record's own currency, so an entry can only move
  // to an account that holds the same one. A transfer cannot end where it began.
  const accountChoices = accountsToOffer(accounts, record.accountName).filter((account) => account.currency === record.currency && account.id !== record.transferAccountId);
  // An entry that covers a period has no single day to change.
  const hasDay = Boolean(record.localDate);
  const usesCategory = record.kind === "expense" || record.kind === "income" || Boolean(record.category);
  // Same rule as the capture form: only expenses, income, and transfers carry
  // a next-cycle intent.
  const supportsRecurrence = record.kind === "expense" || record.kind === "income" || record.kind === "transfer";
  const autoRecordAllowed = recurrenceAmountMode === "fixed" && Boolean(amount.trim());
  // Records without an active cycle keep the next-cycle controls collapsed to
  // a one-line entry point, so a plain amount edit stays short. Recurring
  // records show a compact summary with the pause/cancel controls and expand
  // the full behavior settings on demand — keeping the dialog short enough to
  // fit without internal scrolling.
  const isRecurring = record.recurrenceStatus === "active" || record.recurrenceStatus === "paused";
  const [recurrenceExpanded, setRecurrenceExpanded] = useState(false);
  const behaviorLabel = recurrenceChoice === "auto-record-next-cycle"
    ? t("capture.autoRecordNextCycle")
    : recurrenceChoice === "prompt-next-cycle"
      ? t("capture.promptNextCycle")
      : t("capture.currentCycleOnly");
  const amountModeLabel = recurrenceAmountMode === "variable" ? t("ledger.variableAmount") : t("ledger.fixedAmount");

  // What the form holds now, as changes to the entry.
  const editedFields = (): Partial<EditableRecordFields> => {
    const patch: Partial<EditableRecordFields> = { amount, category, reason, note };
    // An unknown name left blank stays exactly as it was stored.
    if (counterparty || !record.counterpartyMissing) patch.counterparty = counterparty;
    if (itemName || !record.itemNameMissing) patch.itemName = itemName;
    if (hasDay && localDate) patch.localDate = localDate;
    const account = accountChoices.find((choice) => choice.id === accountId);
    if (account && account.id !== record.accountId) {
      patch.accountId = account.id;
      patch.accountName = account.name;
    }
    if (supportsRecurrence && (
      recurrenceChoice !== record.recurrenceChoice
      || recurrenceAmountMode !== record.recurrenceAmountMode
      || repeatEvery !== (record.repeatEvery ?? "month")
      // Switched on again after it was stopped, with the same choice as then.
      || (recurrenceExpanded && !isRecurring && recurrenceChoice !== "current-cycle-only")
    )) {
      patch.recurrenceChoice = recurrenceChoice;
      patch.recurrenceAmountMode = recurrenceAmountMode;
      patch.repeatEvery = repeatEvery;
      // Choosing a next-cycle intent marks the record as recurring; going
      // back to current-cycle-only turns the recurrence off again.
      patch.recurrenceStatus = recurrenceChoice === "current-cycle-only" ? "inactive" : "active";
    }
    return patch;
  };
  const [transferOpen, setTransferOpen] = useState(false);
  const [otherId, setOtherId] = useState("");
  const otherAccounts = transferChoices.filter((account) => account.id !== accountId);
  const otherAccount = otherAccounts.find((account) => account.id === otherId) ?? otherAccounts[0];

  return (
    <form className="record-editor" aria-label={t("ledger.editRecordTitle", { name: recordTitle(record) })} onSubmit={(event) => {
      event.preventDefault();
      setProblem(onSave(editedFields()));
    }}>
      <div className="record-editor-fields">
      <label className="full-span">
        <span>{t("field.itemName")}</span>
        <input value={itemName} onChange={(event) => setItemName(event.target.value)} />
      </label>
      <AmountField id="record-editor-amount" label={t("field.amount")} currency={record.currency} required value={amount} allowNegative={record.kind === "adjustment"} onChange={setAmount} />
      {hasDay ? (
        <label>
          <span>{t("field.date")}</span>
          <input type="date" required value={localDate} onChange={(event) => setLocalDate(event.target.value)} />
        </label>
      ) : null}
      {usesCategory ? (
        <label>
          <span>{t("field.category")}</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            {category === "" ? <option value="">{t("ai.choose")}</option> : null}
            <CategoryOptions categories={!category || categories.includes(category) ? categories : [category, ...categories]} />
          </select>
        </label>
      ) : null}
      <label>
        <span>{record.kind === "transfer" ? t("ai.field.sourceAccount") : t("field.account")}</span>
        <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          {/* The account may since have been removed; the entry still names it. */}
          {accountChoices.some((account) => account.id === record.accountId) ? null : <option value={record.accountId}>{record.accountName}</option>}
          {accountChoices.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
      </label>
      <label>
        <span>{counterpartyLabelForKind(record.kind)}</span>
        <input value={counterparty} onChange={(event) => setCounterparty(event.target.value)} />
      </label>
      {/* 原因 only belongs to adjustments (調整原因, like the capture form);
          for other kinds it is a redundant free-text field, so it stays hidden
          unless the record already carries a reason from import/voice. */}
      {record.kind === "adjustment" || Boolean(reason.trim()) ? (
        <label>
          <span>{record.kind === "adjustment" ? t("field.adjustmentReason") : t("field.reason")}</span>
          <input value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
      ) : null}
      <label className="full-span">
        <span>{t("field.note")}</span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      {supportsRecurrence && (isRecurring || recurrenceExpanded) ? (
        <fieldset className="recurrence-control full-span" aria-label={t("capture.nextCycleLegend")}>
          <legend>
            {t("capture.nextCycleLegend")}
            {recurrenceExpanded && recurrenceChoice !== "current-cycle-only" ? (
              <span className="recurrence-legend-date">
                {" · "}{nextRepeatText({ ...record, repeatEvery }, localDate)}
              </span>
            ) : null}
          </legend>
          {isRecurring && !recurrenceExpanded ? (
            <div className="recurrence-summary">
              <div className="recurrence-summary-schedule">
                <strong>{nextRepeatText({ ...record, repeatEvery }, localDate)}</strong>
                {record.recurrenceStatus === "paused" ? <span className="recurrence-paused-badge">{t("ledger.pausedBadge")}</span> : null}
              </div>
              <span className="recurrence-summary-text">
                {t(`repeat.every.${repeatEvery}`)} · {behaviorLabel}
                {recurrenceAmountMode === "variable" || !amount.trim() ? ` · ${amountModeLabel}` : ` · ${formatAmountString(amount, record.currency)}`}
              </span>
              <div className="recurrence-summary-actions">
                {onUpdate ? (
                  <button className="secondary-action" type="button" onClick={() => onUpdate({ recurrenceStatus: record.recurrenceStatus === "active" ? "paused" : "active" })}>
                    {record.recurrenceStatus === "active" ? t("ledger.pauseCycle") : t("ledger.resumeCycle")}
                  </button>
                ) : null}
                {onUpdate ? (
                  <ConfirmActionButton label={t("ledger.cancelCycle")} message={t("ledger.cancelCycleConfirm")} onConfirm={() => onUpdate({ recurrenceStatus: "cancelled" })} />
                ) : null}
                <button className="quiet-action" type="button" onClick={() => setRecurrenceExpanded(true)}>
                  {t("ledger.editCycleSettings")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <label htmlFor="record-editor-recurrence-choice" className="recurrence-behavior-label">
                <span>{t("capture.recordBehavior")}</span>
              </label>
              <div className="recurrence-behavior">
                <select
                  id="record-editor-recurrence-choice"
                  value={recurrenceChoice}
                  onChange={(event) => setRecurrenceChoice(event.target.value as RecurrenceChoice)}
                >
                  <option value="current-cycle-only">{t("capture.currentCycleOnly")}</option>
                  <option value="prompt-next-cycle">{t("capture.promptNextCycle")}</option>
                  <option value="auto-record-next-cycle" disabled={!autoRecordAllowed}>{t("capture.autoRecordNextCycle")}</option>
                </select>
              </div>
              {recurrenceChoice === "current-cycle-only" ? (
                <p className="field-help">{t("ledger.currentCycleOnlyHint")}</p>
              ) : (
                <>
                  <label className="repeat-every">
                    <span>{t("repeat.howOften")}</span>
                    <select value={repeatEvery} onChange={(event) => setRepeatEvery(event.target.value as RepeatEvery)}><RepeatEveryOptions /></select>
                  </label>
                  <label className="checkbox-field inline-checkbox">
                    <input
                      type="checkbox"
                      checked={recurrenceAmountMode === "variable"}
                      onChange={(event) => {
                        const variable = event.target.checked;
                        setRecurrenceAmountMode(variable ? "variable" : "fixed");
                        if (variable && recurrenceChoice === "auto-record-next-cycle") setRecurrenceChoice("prompt-next-cycle");
                      }}
                    />
                    <span>{t("capture.amountMayVary")}</span>
                  </label>
                </>
              )}
              {recurrenceChoice === "auto-record-next-cycle" && !autoRecordAllowed ? (
                <p className="field-help">{t("capture.autoRecordHint")}</p>
              ) : null}
              <button
                className="collapse-recurrence"
                type="button"
                onClick={() => {
                  // Collapsing a non-recurring preview discards any unsaved
                  // behavior choice; a recurring record keeps its settings.
                  if (!isRecurring) {
                    setRecurrenceChoice(record.recurrenceChoice);
                    setRecurrenceAmountMode(record.recurrenceAmountMode);
                    setRepeatEvery(record.repeatEvery ?? "month");
                  }
                  setRecurrenceExpanded(false);
                }}
              >
                <span aria-hidden="true">▴</span>
                {t("ledger.collapseRecurrence")}
              </button>
            </>
          )}
        </fieldset>
      ) : null}
      {supportsRecurrence && !isRecurring && !recurrenceExpanded ? (
        <button
          className="set-recurrence-toggle"
          type="button"
          onClick={() => {
            setRecurrenceExpanded(true);
            // Asking for a repeat means one is wanted: start from the safe
            // "ask me first" choice instead of leaving it off.
            if (record.recurrenceChoice === "current-cycle-only") setRecurrenceChoice("prompt-next-cycle");
          }}
        >
          {t("ledger.setRecurrence")}
        </button>
      ) : null}
      {record.kind === "unresolved-expense" && onCompleteDetails ? (
        <button className="set-recurrence-toggle" type="button" onClick={onCompleteDetails}>
          {t("ledger.completeDetails")}
        </button>
      ) : null}
      {onAgain ? (
        <button className="set-recurrence-toggle" type="button" onClick={() => setProblem(onAgain())}>
          {t("ledger.recordAgain")}
        </button>
      ) : null}
      {otherAccounts.length > 0 && onTransfer && !transferOpen ? (
        <button className="set-recurrence-toggle" type="button" onClick={() => setTransferOpen(true)}>
          {t(record.kind === "income" ? "ledger.wasTransferIn" : "ledger.wasTransferOut")}
        </button>
      ) : null}
      {otherAccounts.length > 0 && onTransfer && transferOpen ? (
        <fieldset className="turn-into-transfer full-span">
          <legend>{t(record.kind === "income" ? "ledger.wasTransferIn" : "ledger.wasTransferOut")}</legend>
          <label>
            <span>{t(record.kind === "income" ? "ledger.transferCameFrom" : "ledger.transferWentTo")}</span>
            <select value={otherAccount?.id ?? ""} onChange={(event) => setOtherId(event.target.value)}>
              {otherAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          <button className="secondary-action" type="button" onClick={() => { if (otherAccount) setProblem(onTransfer(otherAccount, editedFields())); }}>{t("ledger.turnIntoTransfer")}</button>
        </fieldset>
      ) : null}
      {onRefund ? (
        <button className="set-recurrence-toggle" type="button" onClick={onRefund}>
          {t("ledger.recordRefund")}
        </button>
      ) : null}
      </div>
      <div className="record-editor-footer full-span">
        {problem ? <p className="form-error" role="alert">{problem}</p> : null}
        <div className="record-editor-actions">
          <button className="primary-action" type="submit">{t("ledger.saveChanges")}</button>
          <button className="quiet-action" type="button" onClick={onCancel}>{t("ledger.cancel")}</button>
          <button className="text-action danger-action record-editor-delete" type="button" onClick={onDelete}><Trash2 size={18} aria-hidden="true" />{deleteLabel}</button>
        </div>
      </div>
    </form>
  );
}

/** What to fill in from an earlier entry, spelled out so one tap holds no surprise. */
function HistorySuggestions({ suggestions, onApply }: Readonly<{
  suggestions: readonly HistorySuggestion[];
  onApply: (patch: HistorySuggestion["patch"]) => void;
}>) {
  const { t } = useI18n();
  if (suggestions.length === 0) return null;
  return (
    <section className="history-suggestions" aria-label={t("ledger.historyAria")}>
      {suggestions.map(({ id, patch }) => (
        <button key={id} type="button" onClick={() => onApply(patch)}>
          <span>{[patch.itemName, patch.counterparty, patch.category, patch.account].filter(Boolean).join(" · ")}</span>
          {patch.amount ? <strong>{formatAmountString(patch.amount, patch.currency ?? "TWD")}</strong> : null}
        </button>
      ))}
    </section>
  );
}

function adjustAmount(value: string, delta: number, allowNegative: boolean): string {
  const current = Number(value);

  if (!Number.isFinite(current)) {
    return delta > 0 || allowNegative ? String(delta) : "";
  }

  // 64.1 - 10 is 54.099999999999994 to a computer.
  const next = Number((current + delta).toFixed(2));
  return String(allowNegative ? next : Math.max(0, next));
}

function AmountField({
  id,
  label,
  value,
  required = false,
  allowNegative = false,
  placeholder = "100",
  currency,
  onChange,
}: Readonly<{
  id: string;
  label: string;
  value: string;
  required?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  currency?: string;
  onChange: (value: string) => void;
}>) {
  const { t } = useI18n();
  const steps = [-1000, -100, -10, 10, 100, 1000];
  const visibleSteps = allowNegative || value.trim() ? steps : steps.filter((step) => step > 0);
  const currentAmount = Number(value);

  return (
    <div className="form-field amount-field">
      <div className="amount-head">
        <label htmlFor={id}>
          <span>{label}</span>
        </label>
        {currency ? <span className="amount-currency">{currencyMark(currency)}</span> : null}
        <div className={`amount-steps ${visibleSteps.length === 3 ? "positive-only" : ""}`} aria-label={t("ledger.quickAdjustAria", { label })}>
          {visibleSteps.map((step) => (
            <button
              key={step}
              className="amount-step"
              type="button"
              aria-label={`${step > 0 ? t("ledger.increase") : t("ledger.decrease")}${label} ${Math.abs(step)}`}
              disabled={!allowNegative && step < 0 && (!Number.isFinite(currentAmount) || currentAmount <= 0)}
              onClick={() => onChange(adjustAmount(value, step, allowNegative))}
            >
              {formatAmountStep(step)}
            </button>
          ))}
        </div>
      </div>
      <div className="amount-control">
        <input
          id={id}
          required={required}
          inputMode="decimal"
          min={allowNegative ? undefined : "0"}
          // "any" and not "1": the browser's step check would reject every
          // decimal amount (a USD 98,765.43 expense), and because native
          // validation runs before submit, the form would silently do nothing.
          // Amount precision is the app's own rule (currencyPrecision).
          step="any"
          type="number"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
        />
      </div>
    </div>
  );
}

function QuickAccountSetup({
  accountName,
  currency,
  accountType = "cash",
  allowNegativeBalance = true,
  initialBalance,
  initialBalanceDate,
  error,
  onAccountNameChange,
  onCurrencyChange,
  onAccountTypeChange,
  onAllowNegativeBalanceChange,
  onInitialBalanceChange,
  onInitialBalanceDateChange,
  onConfirm,
  onCancel,
}: Readonly<{
  accountName: string;
  currency: string;
  accountType?: string;
  allowNegativeBalance?: boolean;
  initialBalance: string;
  initialBalanceDate: string;
  error: string;
  onAccountNameChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  onAccountTypeChange?: (value: string) => void;
  onAllowNegativeBalanceChange?: (value: boolean) => void;
  onInitialBalanceChange: (value: string) => void;
  onInitialBalanceDateChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}>) {
  const { t } = useI18n();
  return (
    <div className="quick-account-backdrop">
    <dialog className="quick-account" aria-label={t("capture.quickAccountAria")} open>
      <QuickAccountHeading />
      <QuickAccountFields
        accountName={accountName}
        currency={currency}
        accountType={accountType}
        allowNegativeBalance={allowNegativeBalance}
        initialBalance={initialBalance}
        initialBalanceDate={initialBalanceDate}
        onAccountNameChange={onAccountNameChange}
        onCurrencyChange={onCurrencyChange}
        onAccountTypeChange={onAccountTypeChange}
        onAllowNegativeBalanceChange={onAllowNegativeBalanceChange}
        onInitialBalanceChange={onInitialBalanceChange}
        onInitialBalanceDateChange={onInitialBalanceDateChange}
      />
      <QuickAccountActions onConfirm={onConfirm} onCancel={onCancel} />
      {error ? <p className="quick-account-error" role="alert">{error}</p> : null}
    </dialog>
    </div>
  );
}

function QuickAccountHeading() {
  const { t } = useI18n();
  return (
    <header className="quick-account-heading">
      <div>
        <span className="eyebrow">{t("capture.quickAccountEyebrow")}</span>
        <h3>{t("capture.quickAccountTitle")}</h3>
      </div>
      <p>{t("capture.quickAccountCopy")}</p>
    </header>
  );
}

function QuickAccountFields({
  accountName,
  currency,
  accountType,
  allowNegativeBalance,
  initialBalance,
  initialBalanceDate,
  onAccountNameChange,
  onCurrencyChange,
  onAccountTypeChange,
  onAllowNegativeBalanceChange,
  onInitialBalanceChange,
  onInitialBalanceDateChange,
}: Readonly<{
  accountName: string;
  currency: string;
  accountType: string;
  allowNegativeBalance: boolean;
  initialBalance: string;
  initialBalanceDate: string;
  onAccountNameChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  onAccountTypeChange?: (value: string) => void;
  onAllowNegativeBalanceChange?: (value: boolean) => void;
  onInitialBalanceChange: (value: string) => void;
  onInitialBalanceDateChange: (value: string) => void;
}>) {
  const { t } = useI18n();
  return (
    <>
      <label>
        <span>{t("field.accountName")}</span>
        <input required value={accountName} onChange={(event) => onAccountNameChange(event.target.value)} placeholder={t("capture.dailyWalletPlaceholder")} />
      </label>
      <label>
        <span>{t("field.currency")}</span>
        <select value={currency} onChange={(event) => onCurrencyChange(event.target.value)}>
          <option value="TWD">TWD</option>
          <option value="JPY">JPY</option>
          <option value="USD">USD</option>
        </select>
      </label>
      <label>
        <span>{t("field.accountType")}</span>
        <select value={accountType} onChange={(event) => onAccountTypeChange?.(event.target.value)}>
          <option value="cash">{t("field.accountTypeCash")}</option>
          <option value="bank">{t("field.accountTypeBank")}</option>
          <option value="card">{t("field.accountTypeCard")}</option>
          <option value="wallet">{t("field.accountTypeWallet")}</option>
          <option value="other">{t("field.accountTypeOther")}</option>
        </select>
      </label>
      <label className="checkbox-row">
        <input type="checkbox" checked={allowNegativeBalance} onChange={(event) => onAllowNegativeBalanceChange?.(event.target.checked)} />
        <span>{t("capture.allowNegativeBalance")}</span>
      </label>
      <AmountField id="quick-account-initial-balance" label={t("capture.initialBalanceOptional")} value={initialBalance} onChange={onInitialBalanceChange} placeholder={t("capture.balanceEmptyStartsZero")} />
      {hasPositiveInitialBalance(initialBalance) ? <label>
        <span>{t("field.balanceAsOf")}</span>
        <input type="date" required value={initialBalanceDate} onChange={(event) => onInitialBalanceDateChange(event.target.value)} />
      </label> : null}
    </>
  );
}

function hasPositiveInitialBalance(value: string): boolean {
  const amount = Number(value.trim());
  return value.trim() !== "" && Number.isFinite(amount) && amount > 0;
}

function QuickAccountActions({ onConfirm, onCancel }: Readonly<{ onConfirm: () => void; onCancel: () => void }>) {
  const { t } = useI18n();
  return (
    <div className="quick-account-actions">
      <button className="primary-action" type="button" onClick={onConfirm}>{t("capture.addAndUse")}</button>
      <button className="quiet-action" type="button" onClick={onCancel}>{t("capture.cancel")}</button>
    </div>
  );
}

function useMealCapture(
  onSaveMeal: (meal: MealEntry) => void,
  onQueueUploads: (items: UploadQueueItem[], files?: File[]) => void,
) {
  const [mealOccurredAt, setMealOccurredAt] = useState(localDateTime);
  const [mealNote, setMealNote] = useState("");
  const [mealPhotoFiles, setMealPhotoFiles] = useState<File[]>([]);
  const [mealError, setMealError] = useState("");
  const [mealSavedMessage, setMealSavedMessage] = useState("");
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);

  const removeMealPhoto = (file: File) => setMealPhotoFiles((current) => current.filter((item) => item !== file));

  const appendMealPhotos = (incoming: File[]) => {
    if (incoming.length === 0) return;
    setMealPhotoFiles((current) => {
      const existing = new Set(current.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      return [...current, ...incoming.filter((file) => !existing.has(`${file.name}:${file.size}:${file.lastModified}`))];
    });
    setMealError("");
  };

  const stopCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
    setIsCameraOpen(false);
  };

  useEffect(() => () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (!isCameraOpen || !cameraStreamRef.current || !cameraVideoRef.current) return;
    try {
      cameraVideoRef.current.srcObject = cameraStreamRef.current;
    } catch {
      setCameraError(t("meal.cameraPreviewFailed"));
      return;
    }
    const playResult = cameraVideoRef.current.play();
    if (playResult && typeof playResult.catch === "function") {
      playResult.catch(() => setCameraError(t("meal.cameraPreviewFailed")));
    }
  }, [isCameraOpen]);

  const openCamera = async () => {
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(t("meal.cameraUnsupported"));
      return;
    }
    try {
      cameraStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
      setIsCameraOpen(true);
    } catch {
      cameraStreamRef.current = null;
      setCameraError(t("meal.cameraDenied"));
    }
  };

  const captureCameraPhoto = () => {
    const video = cameraVideoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError(t("meal.cameraNotReady"));
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) {
        setCameraError(t("meal.photoCreateFailed"));
        return;
      }
      appendMealPhotos([new File([blob], `meal-${Date.now()}.jpg`, { type: "image/jpeg" })]);
      stopCamera();
    }, "image/jpeg", 0.92);
  };

  const handleMealSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const mediaValidation = validateMediaBatch(mealPhotoFiles);
    if (!mediaValidation.ok) {
      setMealError(mediaValidation.error ?? t("meal.photosOverLimit"));
      return;
    }
    const mealId = `meal-${crypto.randomUUID()}`;
    const queuedMedia = queueUploadFiles(mealPhotoFiles, mealId, "meal-photo");
    const meal = createMealEntry({ occurredAt: mealOccurredAt, note: mealNote, mediaAssetIds: queuedMedia.map((item) => item.id) }, mealId);
    if (!meal) {
      setMealError(t("meal.selectTimeError"));
      return;
    }
    onSaveMeal(meal);
    onQueueUploads(queuedMedia, mealPhotoFiles);
    setMealError("");
    setMealSavedMessage(t("meal.saved"));
    setMealOccurredAt(localDateTime());
    setMealNote("");
    setMealPhotoFiles([]);
  };

  return {
    mealOccurredAt,
    setMealOccurredAt,
    mealNote,
    setMealNote,
    mealPhotoFiles,
    mealError,
    setMealError,
    mealSavedMessage,
    isCameraOpen,
    cameraError,
    cameraVideoRef,
    appendMealPhotos,
    removeMealPhoto,
    stopCamera,
    openCamera,
    captureCameraPhoto,
    handleMealSubmit,
  };
}

function useScanCapture(
  captureIntent: CaptureIntent,
  onSaveScans: (scans: TemporaryScan[]) => void,
  onQueueUploads: (items: UploadQueueItem[], files?: File[]) => void,
) {
  const [scanError, setScanError] = useState("");

  const addScans = (files: File[]) => {
    setScanError("");
    if (files.length === 0 || (captureIntent !== "scan-invoice" && captureIntent !== "scan-receipt")) return;
    const mediaValidation = validateMediaBatch(files);
    if (!mediaValidation.ok) {
      setScanError(mediaValidation.error ?? t("scan.overLimit"));
      return;
    }
    const queuedMedia = queueUploadFiles(files, `scan-${crypto.randomUUID()}`, captureIntent === "scan-invoice" ? "invoice-scan" : "receipt-scan");
    onSaveScans(files
      .map((file, index) => createTemporaryScan({ intent: captureIntent, fileName: file.name, mimeType: file.type, byteSize: file.size }, queuedMedia[index].id))
      .filter((scan): scan is TemporaryScan => Boolean(scan)));
    onQueueUploads(queuedMedia, files);
  };

  return { scanError, addScans };
}

function CaptureStartPanel({
  captureIntent,
  selectedCaptureAction,
  actionIcons,
  onSelectIntent,
  waiting,
}: Readonly<{
  captureIntent: CaptureIntent;
  selectedCaptureAction: (typeof captureIntents)[number];
  actionIcons: Record<CaptureIntent, LucideIcon>;
  onSelectIntent: (intent: CaptureIntent) => void;
  /** Photos that still wait for their entry, so the badge on 專區 can be followed. */
  waiting: Partial<Record<CaptureIntent, number>>;
}>) {
  const { t } = useI18n();
  return (
    <section className="capture-start" aria-labelledby="capture-start-title">
      <div className="capture-start-heading">
        <div>
          <h2 id="capture-start-title">{t("capture.whatToRecord")}</h2>
        </div>
      </div>
      <div className="capture-intent-picker" role="toolbar" aria-label={t("capture.intentPickerAria")}>
        {captureIntents.map((action) => {
          const Icon = actionIcons[action.id];
          const selected = captureIntent === action.id;
          return (
            <button
              aria-pressed={selected}
              className={`capture-intent-button ${selected ? "selected" : ""}`}
              type="button"
              key={action.id}
              onClick={() => onSelectIntent(action.id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{t(action.labelKey)}</span>
              {waiting[action.id] ? <strong className="capture-intent-count" aria-label={t("scan.waitingCount", { count: waiting[action.id] ?? 0 })}>{waiting[action.id]}</strong> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}

type ManualLedgerFormProps = {
  form: DraftForm;
  accounts: LocalAccount[];
  hasSelectedAccount: boolean;
  isUnresolvedExpense: boolean;
  isTransfer: boolean;
  needsCategory: boolean;
  categoryOptions: string[];
  needsCounterparty: boolean;
  counterpartyLabel: string;
  sourceOptions: string[];
  refundableRecords: LocalLedgerRecord[];
  selectRefunded: (ids: string[]) => void;
  setRefundSubtype: (subtype: DraftForm["refundSubtype"]) => void;
  selectedRefundIds: string[];
  selectedRefundHasDifferentCurrency: boolean;
  refundDifferenceNeedsClassification: boolean;
  refundDifferenceLabel: string;
  merchantSuggestions: HistorySuggestion[];
  itemSuggestions: HistorySuggestion[];
  supportsRecurrence: boolean;
  autoRecordAllowed: boolean;
  hasUnsavedChanges: boolean;
  showCancelChoices: boolean;
  formError: string | null;
  savedMessage: string;
  onUndoSaved: (() => void) | null;
  budgetNote: ReactNode;
  onOpenLedger: () => void;
  quickAccountField: QuickAccountField | null;
  quickAccountProps: React.ComponentProps<typeof QuickAccountSetup>;
  isAddingCategory: boolean;
  quickCategoryName: string;
  quickCategoryError: string;
  isAddingSource: boolean;
  quickSourceName: string;
  quickSourceError: string;
  setForm: Dispatch<SetStateAction<DraftForm>>;
  setFormError: Dispatch<SetStateAction<string | null>>;
  setSavedMessage: Dispatch<SetStateAction<string>>;
  updateForm: (field: keyof DraftForm, value: string) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  beginQuickAccountSetup: (field: QuickAccountField) => void;
  onStartWithCash: () => void;
  setTimePrecision: (precision: DraftForm["timePrecision"]) => void;
  setMonthRange: (month: string) => void;
  selectSourceAccount: (name: string) => void;
  selectDestinationAccount: (name: string) => void;
  selectFeeAccount: (name: string) => void;
  setTransferMode: (mode: DraftForm["transferMode"]) => void;
  setRecordKind: (kind: DraftForm["kind"]) => void;
  applySuggestion: (patch: HistorySuggestion["patch"]) => void;
  setIsAddingCategory: Dispatch<SetStateAction<boolean>>;
  setQuickCategoryName: Dispatch<SetStateAction<string>>;
  setQuickCategoryError: Dispatch<SetStateAction<string>>;
  addQuickCategory: () => void;
  setIsAddingSource: Dispatch<SetStateAction<boolean>>;
  setQuickSourceName: Dispatch<SetStateAction<string>>;
  setQuickSourceError: Dispatch<SetStateAction<string>>;
  addQuickSource: () => void;
  resetEntry: () => void;
  keepEntryAsDraft: () => void;
  setShowCancelChoices: Dispatch<SetStateAction<boolean>>;
};

type ManualLedgerDetailsProps = Pick<ManualLedgerFormProps,
  | "form"
  | "accounts"
  | "isTransfer"
  | "needsCategory"
  | "categoryOptions"
  | "needsCounterparty"
  | "counterpartyLabel"
  | "sourceOptions"
  | "refundableRecords"
  | "selectRefunded"
  | "setRefundSubtype"
  | "selectedRefundIds"
  | "selectedRefundHasDifferentCurrency"
  | "refundDifferenceNeedsClassification"
  | "refundDifferenceLabel"
  | "merchantSuggestions"
  | "itemSuggestions"
  | "quickAccountField"
  | "quickAccountProps"
  | "isAddingCategory"
  | "quickCategoryName"
  | "quickCategoryError"
  | "isAddingSource"
  | "quickSourceName"
  | "quickSourceError"
  | "setForm"
  | "updateForm"
  | "beginQuickAccountSetup"
  | "selectDestinationAccount"
  | "selectFeeAccount"
  | "setTransferMode"
  | "applySuggestion"
  | "setIsAddingCategory"
  | "setQuickCategoryName"
  | "setQuickCategoryError"
  | "addQuickCategory"
  | "setIsAddingSource"
  | "setQuickSourceName"
  | "setQuickSourceError"
  | "addQuickSource"
>;

type ManualLedgerPartyFieldsProps = Pick<ManualLedgerDetailsProps,
  | "form" | "needsCategory" | "categoryOptions" | "needsCounterparty" | "counterpartyLabel" | "sourceOptions"
  | "refundableRecords" | "selectRefunded" | "setRefundSubtype" | "selectedRefundIds" | "merchantSuggestions" | "itemSuggestions" | "isAddingCategory"
  | "quickCategoryName" | "quickCategoryError" | "isAddingSource" | "quickSourceName" | "quickSourceError"
  | "setForm" | "updateForm" | "applySuggestion" | "setIsAddingCategory"
  | "setQuickCategoryName" | "setQuickCategoryError" | "addQuickCategory" | "setIsAddingSource"
  | "setQuickSourceName" | "setQuickSourceError" | "addQuickSource"
>;

function ManualLedgerPartyFields({
  form, needsCategory, categoryOptions, needsCounterparty, counterpartyLabel, sourceOptions, refundableRecords, selectRefunded, setRefundSubtype,
  selectedRefundIds, merchantSuggestions, itemSuggestions, isAddingCategory, quickCategoryName, quickCategoryError,
  isAddingSource, quickSourceName, quickSourceError, setForm, updateForm, applySuggestion,
  setIsAddingCategory, setQuickCategoryName, setQuickCategoryError, addQuickCategory, setIsAddingSource,
  setQuickSourceName, setQuickSourceError, addQuickSource,
}: Readonly<ManualLedgerPartyFieldsProps>) {
  const { t } = useI18n();
  return (
    <>
      {needsCategory ? (
        <div className="form-field">
          <label htmlFor="entry-category"><span>{t("field.category")}</span></label>
          <div className="field-control-row">
            <select id="entry-category" required value={form.category} onChange={(event) => updateForm("category", event.target.value)}>
              <option value="">{t("capture.selectCategory")}</option>
              <CategoryOptions categories={categoryOptions} />
            </select>
            <button className="icon-button" type="button" aria-label={t("capture.addCategory")} title={t("capture.addCategory")} onClick={() => { setIsAddingCategory(true); setQuickCategoryError(""); }}>
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
          {isAddingCategory ? (
            <section className="quick-category" aria-label={t("capture.quickCategoryAria")}>
              <label><span>{t("field.newCategoryName")}</span><input value={quickCategoryName} onChange={(event) => { setQuickCategoryName(event.target.value); setQuickCategoryError(""); }} placeholder={t("capture.homePlaceholder")} /></label>
              <div className="quick-account-actions">
                <button className="primary-action" type="button" onClick={addQuickCategory}>{t("capture.addAndUse")}</button>
                <button className="quiet-action" type="button" onClick={() => { setIsAddingCategory(false); setQuickCategoryError(""); }}>{t("capture.cancel")}</button>
              </div>
              {quickCategoryError ? <p className="quick-account-error" role="alert">{quickCategoryError}</p> : null}
            </section>
          ) : null}
        </div>
      ) : null}
      {needsCounterparty ? (
        <ManualLedgerCounterpartyField
          form={form}
          counterpartyLabel={counterpartyLabel}
          sourceOptions={sourceOptions}
          isAddingSource={isAddingSource}
          quickSourceName={quickSourceName}
          quickSourceError={quickSourceError}
          updateForm={updateForm}
          setIsAddingSource={setIsAddingSource}
          setQuickSourceName={setQuickSourceName}
          setQuickSourceError={setQuickSourceError}
          addQuickSource={addQuickSource}
        />
      ) : null}
      {form.kind === "refund" ? (
        <>
          <label><span>{t("field.refundType")}</span><select value={form.refundSubtype} onChange={(event) => setRefundSubtype(event.target.value as DraftForm["refundSubtype"])}><option value="refund">{t("capture.storeRefund")}</option><option value="payback">{t("capture.friendPayback")}</option></select></label>
          <RefundPicker expenses={refundableRecords} selectedIds={selectedRefundIds} onChange={selectRefunded} />
        </>
      ) : null}
      {form.kind === "expense" ? (
        <div className="form-field entry-item-name-field">
          <label htmlFor="entry-item-name"><span>{t("field.itemName")}</span></label>
          <input id="entry-item-name" placeholder={t("capture.optional")} value={form.itemName} onChange={(event) => updateForm("itemName", event.target.value)} />
        </div>
      ) : null}
      <HistorySuggestions suggestions={itemSuggestions.length > 0 ? itemSuggestions : merchantSuggestions} onApply={applySuggestion} />
    </>
  );
}

type ManualLedgerCounterpartyFieldProps = Pick<ManualLedgerPartyFieldsProps,
  | "form" | "counterpartyLabel" | "sourceOptions" | "isAddingSource"
  | "quickSourceName" | "quickSourceError" | "updateForm"
  | "setIsAddingSource" | "setQuickSourceName" | "setQuickSourceError" | "addQuickSource"
>;

function ManualLedgerCounterpartyField({
  form, counterpartyLabel, sourceOptions, isAddingSource, quickSourceName, quickSourceError,
  updateForm, setIsAddingSource, setQuickSourceName, setQuickSourceError,
  addQuickSource,
}: Readonly<ManualLedgerCounterpartyFieldProps>) {
  const { t } = useI18n();
  const isIncomeSource = form.kind === "income" || form.kind === "fund-addition";
  if (isIncomeSource) {
    return (
      <div className="form-field">
        <label htmlFor="entry-source">{t("field.source")}</label>
        <div className="field-control-row">
          <select id="entry-source" required value={form.counterparty} onChange={(event) => updateForm("counterparty", event.target.value)}>
            <option value="">{t("capture.selectSource")}</option>
            {sourceOptions.map((source) => <option key={source} value={source}>{source}</option>)}
          </select>
          <button className="icon-button" type="button" aria-label={t("capture.addSource")} title={t("capture.addSource")} onClick={() => { setIsAddingSource(true); setQuickSourceError(""); }}>
            <Plus size={18} aria-hidden="true" />
          </button>
        </div>
        {isAddingSource ? (
          <section className="quick-category" aria-label={t("capture.quickSourceAria")}>
            <label htmlFor="quick-source-name">{t("field.newSource")}</label>
            <input id="quick-source-name" required value={quickSourceName} onChange={(event) => { setQuickSourceName(event.target.value); setQuickSourceError(""); }} placeholder={t("capture.parentsPlaceholder")} />
            <div className="quick-account-actions">
              <button className="primary-action" type="button" onClick={addQuickSource}>{t("capture.addAndUse")}</button>
              <button className="quiet-action" type="button" onClick={() => { setIsAddingSource(false); setQuickSourceError(""); }}>{t("capture.cancel")}</button>
            </div>
            {quickSourceError ? <p className="quick-account-error" role="alert">{quickSourceError}</p> : null}
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="form-field">
      <label htmlFor="entry-counterparty"><span>{counterpartyLabel}</span></label>
      <input id="entry-counterparty" {...(form.kind === "expense" ? { placeholder: t("capture.optional") } : { required: true, pattern: String.raw`.*\S.*`, title: t("capture.enterMerchantTitle", { label: counterpartyLabel }) })} value={form.counterparty} onChange={(event) => updateForm("counterparty", event.target.value)} />
    </div>
  );
}

type ManualLedgerMoneyFieldsProps = Pick<ManualLedgerDetailsProps,
  | "form" | "accounts" | "isTransfer" | "quickAccountField" | "quickAccountProps" | "selectedRefundHasDifferentCurrency"
  | "refundDifferenceNeedsClassification" | "refundDifferenceLabel" | "setForm" | "updateForm" | "beginQuickAccountSetup"
  | "selectDestinationAccount" | "selectFeeAccount" | "setTransferMode"
>;

function ManualLedgerMoneyFields({
  form, accounts, isTransfer, quickAccountField, quickAccountProps, selectedRefundHasDifferentCurrency,
  refundDifferenceNeedsClassification, refundDifferenceLabel, setForm, updateForm, beginQuickAccountSetup,
  selectDestinationAccount, selectFeeAccount, setTransferMode,
}: Readonly<ManualLedgerMoneyFieldsProps>) {
  const { t } = useI18n();
  return (
    <>
      {isTransfer ? <TransferFields form={form} accounts={accounts} quickAccountField={quickAccountField} quickAccountProps={quickAccountProps} onBeginQuickAccountSetup={beginQuickAccountSetup} onSelectDestinationAccount={selectDestinationAccount} onSetTransferMode={setTransferMode} /> : null}
      <AmountField id="entry-amount" label={isTransfer && form.transferMode === "cross-currency" ? t("field.sourceAmount") : t("field.amount")} required value={form.amount} currency={form.currency} allowNegative={form.kind === "adjustment"} onChange={(value) => updateForm("amount", value)} />
      {isTransfer && form.transferMode === "cross-currency" ? <><AmountField id="entry-destination-amount" label={t("field.destinationAmount")} required value={form.destinationAmount} currency={form.destinationCurrency} onChange={(value) => updateForm("destinationAmount", value)} /></> : null}
      {isTransfer ? <label className="full-span checkbox-field"><input type="checkbox" checked={form.feeEnabled} onChange={(event) => setForm((current) => ({ ...current, feeEnabled: event.target.checked }))} /><span>{t("capture.addTransferFee")}</span></label> : null}
      {isTransfer && form.feeEnabled ? <FeeFields form={form} accounts={accounts} quickAccountField={quickAccountField} quickAccountProps={quickAccountProps} onBeginQuickAccountSetup={beginQuickAccountSetup} onSelectFeeAccount={selectFeeAccount} onUpdateForm={updateForm} /> : null}
      {form.kind === "refund" ? <RefundFields form={form} selectedRefundHasDifferentCurrency={selectedRefundHasDifferentCurrency} refundDifferenceNeedsClassification={refundDifferenceNeedsClassification} refundDifferenceLabel={refundDifferenceLabel} updateForm={updateForm} /> : null}
      {form.kind === "adjustment" ? <label className="full-span"><span>{t("field.adjustmentReason")}</span><textarea required value={form.reason} onChange={(event) => updateForm("reason", event.target.value)} /></label> : null}
    </>
  );
}

function RefundFields({ form, selectedRefundHasDifferentCurrency, refundDifferenceNeedsClassification, refundDifferenceLabel, updateForm }: Readonly<Pick<ManualLedgerMoneyFieldsProps, "form" | "selectedRefundHasDifferentCurrency" | "refundDifferenceNeedsClassification" | "refundDifferenceLabel" | "updateForm">>) {
  const { t } = useI18n();
  const differenceDescription = selectedRefundHasDifferentCurrency
    ? t("capture.differenceCurrency")
    : t("capture.differenceExcess");
  return (
    <>
      <label className="full-span"><span>{t("field.refundReason")}</span><input placeholder={t("capture.optional")} value={form.refundReason} onChange={(event) => updateForm("refundReason", event.target.value)} /></label>
      {refundDifferenceNeedsClassification ? (
        <label className="full-span warning-field">
          <span>{refundDifferenceLabel}</span>
          <select aria-label={refundDifferenceLabel} value={form.refundExcessHandling} onChange={(event) => updateForm("refundExcessHandling", event.target.value as DraftForm["refundExcessHandling"])}>
            <option value="unclassified">{t("capture.selectClassification")}</option>
            <option value="income">{t("capture.excessIncome")}</option>
            <option value="negative-expense">{t("capture.excessNegativeExpense")}</option>
            <option value="exchange_difference">{t("capture.excessExchangeDifference")}</option>
          </select>
          <small>{differenceDescription}</small>
        </label>
      ) : null}
    </>
  );
}

/** Spending and income start with how much and what for; the rest is mostly filled in already. */
// 現金, and Savings (USD): the currency is said when it is not the usual one.
function accountOption(account: LocalAccount): string {
  return account.currency === "TWD" ? account.name : `${account.name} (${account.currency})`;
}

function startsWithAmount(form: DraftForm): boolean {
  return form.kind === "expense" || form.kind === "income";
}

function ManualLedgerDetails(props: Readonly<ManualLedgerDetailsProps>) {
  const amountFirst = startsWithAmount(props.form);
  return (
    <fieldset className="entry-details">
      {amountFirst ? <ManualLedgerMoneyFields {...props} /> : null}
      <ManualLedgerPartyFields {...props} />
      {amountFirst ? null : <ManualLedgerMoneyFields {...props} />}
    </fieldset>
  );
}

type ManualLedgerTimingFieldsProps = Pick<ManualLedgerFormProps, "form" | "isUnresolvedExpense" | "setTimePrecision" | "setMonthRange" | "updateForm" | "setRecordKind"> & {
  hasSelectedAccount: boolean;
};

type ManualLedgerAccountFieldProps = Pick<ManualLedgerFormProps, "form" | "accounts" | "isTransfer" | "quickAccountField" | "quickAccountProps" | "beginQuickAccountSetup" | "selectSourceAccount">;

function ManualLedgerAccountField({
  form, accounts, isTransfer, quickAccountField, quickAccountProps, beginQuickAccountSetup, selectSourceAccount,
}: Readonly<ManualLedgerAccountFieldProps>) {
  const { t } = useI18n();
  return (
    <div className={`form-field entry-account-field ${isTransfer ? "" : "entry-account-last"}`}>
      <label htmlFor="entry-account"><span>{isTransfer ? t("capture.sourceAccount") : t("field.account")}</span></label>
      <div className="field-control-row">
        <select id="entry-account" required disabled={accounts.length === 0} value={form.account} onChange={(event) => selectSourceAccount(event.target.value)}>
          <option value="">{accounts.length === 0 ? t("capture.addAccount") : t("capture.selectAccount")}</option>
          {accountsToOffer(accounts, form.account).map((account) => <option key={account.id} value={account.name}>{accountOption(account)}</option>)}
        </select>
        <button className="icon-button" type="button" aria-label={t("capture.addAccount")} title={t("capture.addAccount")} onClick={() => beginQuickAccountSetup("account")}><Plus size={18} aria-hidden="true" /></button>
      </div>
      {accounts.length === 0 ? <p className="field-help">{t("capture.needAccountFirst")}</p> : null}
      {quickAccountField === "account" ? <QuickAccountSetup {...quickAccountProps} /> : null}
    </div>
  );
}

function ManualLedgerTimingFields({
  form, hasSelectedAccount, isUnresolvedExpense, setTimePrecision, setMonthRange, updateForm, setRecordKind,
}: Readonly<ManualLedgerTimingFieldsProps>) {
  const { t } = useI18n();
  return (
    <>
      {hasSelectedAccount && !isUnresolvedExpense ? (
        <div className="form-field entry-date-field">
          <label htmlFor="entry-date"><span>{t("field.date")}</span></label>
          <input id="entry-date" required type="date" value={form.date} onChange={(event) => updateForm("date", event.target.value)} />
        </div>
      ) : null}
      {hasSelectedAccount && !isUnresolvedExpense ? (
        <div className="form-field entry-kind-field">
          <label htmlFor="entry-kind"><span>{t("field.kind")}</span></label>
          <select id="entry-kind" value={form.kind} onChange={(event) => setRecordKind(event.target.value as DraftForm["kind"])}>
            {draftKinds.map((kind) => (
              <option key={kind} value={kind}>
                {kindLabel(kind)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {hasSelectedAccount && isUnresolvedExpense ? (
        <section className="full-span time-precision-fields" aria-label={t("capture.unresolvedTimeAria")}>
          <fieldset className="segmented-fieldset">
            <legend>{t("field.timePrecision")}</legend>
            <div className="segmented-control">
              {(["day", "month", "period"] as const).map((precision) => (
                <label className={form.timePrecision === precision ? "active" : ""} key={precision}>
                  <input checked={form.timePrecision === precision} name="time-precision" type="radio" value={precision} onChange={() => setTimePrecision(precision)} />
                  <span>{timePrecisionLabel(precision)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {form.timePrecision === "day" ? <label><span>{t("field.date")}</span><input required type="date" value={form.date} onChange={(event) => updateForm("date", event.target.value)} /></label> : null}
          {form.timePrecision === "month" ? <label><span>{t("field.recordMonth")}</span><input required type="month" value={form.periodStart.slice(0, 7)} onChange={(event) => setMonthRange(event.target.value)} /></label> : null}
          {form.timePrecision === "period" ? <div className="period-range"><label><span>{t("field.periodStart")}</span><input required type="date" value={form.periodStart} onChange={(event) => updateForm("periodStart", event.target.value)} /></label><label><span>{t("field.periodEnd")}</span><input required type="date" value={form.periodEnd} onChange={(event) => updateForm("periodEnd", event.target.value)} /></label></div> : null}
        </section>
      ) : null}
    </>
  );
}


function ManualLedgerForm(props: Readonly<ManualLedgerFormProps>) {
  const {
    form, accounts, hasSelectedAccount, isUnresolvedExpense, isTransfer, needsCategory, categoryOptions,
    needsCounterparty, counterpartyLabel, sourceOptions, refundableRecords, selectRefunded, setRefundSubtype, selectedRefundIds,
    selectedRefundHasDifferentCurrency, refundDifferenceNeedsClassification, refundDifferenceLabel,
    merchantSuggestions, itemSuggestions, supportsRecurrence, autoRecordAllowed, hasUnsavedChanges,
    showCancelChoices, formError, savedMessage, onUndoSaved, budgetNote, onOpenLedger, quickAccountField, quickAccountProps, isAddingCategory, quickCategoryName,
    quickCategoryError, isAddingSource, quickSourceName,
     quickSourceError, setForm, setFormError, setSavedMessage, updateForm, handleSubmit, beginQuickAccountSetup, setTimePrecision, setMonthRange,
    selectSourceAccount, selectDestinationAccount, selectFeeAccount, setTransferMode, setRecordKind,
    applySuggestion, setIsAddingCategory, setQuickCategoryName, setQuickCategoryError,
    addQuickCategory, setIsAddingSource, setQuickSourceName, setQuickSourceError, addQuickSource, resetEntry,
    keepEntryAsDraft, setShowCancelChoices,
  } = props;
  const { t } = useI18n();
  const accountLast = hasSelectedAccount && startsWithAmount(form);
  const accountField = <ManualLedgerAccountField form={form} accounts={accounts} isTransfer={isTransfer} quickAccountField={quickAccountField} quickAccountProps={quickAccountProps} beginQuickAccountSetup={beginQuickAccountSetup} selectSourceAccount={selectSourceAccount} />;
  return (
    <form className={`draft-form ${hasSelectedAccount ? "has-selected-account" : "needs-account"}${accountLast ? " account-last" : ""}`} id="manual-draft-form" onSubmit={handleSubmit}>
              <ManualLedgerTimingFields form={form} hasSelectedAccount={hasSelectedAccount} isUnresolvedExpense={isUnresolvedExpense} setTimePrecision={setTimePrecision} setMonthRange={setMonthRange} updateForm={updateForm} setRecordKind={setRecordKind} />
              {accountLast ? null : accountField}
              {hasSelectedAccount ? (
                <ManualLedgerDetails
                  form={form}
                  accounts={accounts}
                  isTransfer={isTransfer}
                  needsCategory={needsCategory}
                  categoryOptions={categoryOptions}
                  needsCounterparty={needsCounterparty}
                  counterpartyLabel={counterpartyLabel}
                  sourceOptions={sourceOptions}
                  refundableRecords={refundableRecords}
                  selectRefunded={selectRefunded}
                  setRefundSubtype={setRefundSubtype}
                  selectedRefundIds={selectedRefundIds}
                  selectedRefundHasDifferentCurrency={selectedRefundHasDifferentCurrency}
                  refundDifferenceNeedsClassification={refundDifferenceNeedsClassification}
                  refundDifferenceLabel={refundDifferenceLabel}
                  merchantSuggestions={merchantSuggestions}
                  itemSuggestions={itemSuggestions}
                  quickAccountField={quickAccountField}
                  quickAccountProps={quickAccountProps}
                  isAddingCategory={isAddingCategory}
                  quickCategoryName={quickCategoryName}
                  quickCategoryError={quickCategoryError}
                  isAddingSource={isAddingSource}
                  quickSourceName={quickSourceName}
                  quickSourceError={quickSourceError}
                  setForm={setForm}
                  updateForm={updateForm}
                  beginQuickAccountSetup={beginQuickAccountSetup}
                  selectDestinationAccount={selectDestinationAccount}
                  selectFeeAccount={selectFeeAccount}
                  setTransferMode={setTransferMode}
                  applySuggestion={applySuggestion}
                  setIsAddingCategory={setIsAddingCategory}
                  setQuickCategoryName={setQuickCategoryName}
                  setQuickCategoryError={setQuickCategoryError}
                  addQuickCategory={addQuickCategory}
                  setIsAddingSource={setIsAddingSource}
                  setQuickSourceName={setQuickSourceName}
                  setQuickSourceError={setQuickSourceError}
                  addQuickSource={addQuickSource}
                />
              ) : (
                <div className="entry-details-locked full-span" aria-live="polite">
                  <strong>{t("capture.selectAccountFirst")}</strong>
                  <span>{t("capture.selectAccountFirstDetail")}</span>
                </div>
              )}
              {accountLast ? accountField : null}
              {supportsRecurrence && hasSelectedAccount ? (
                <details className="recurrence-details full-span" open={form.recurrenceChoice !== "current-cycle-only" || undefined}>
                <summary>{t("capture.repeatsMonthly")}</summary>
                <fieldset className="recurrence-control" aria-label={t("capture.nextCycleLegend")}>
                  <legend>
                    {t("capture.nextCycleLegend")}
                    {form.recurrenceChoice !== "current-cycle-only" && form.date ? (
                      <span className="recurrence-legend-date">
                        {" · "}{t("repeat.next", { date: friendlyDate(firstRepeatDate(form.date, localToday(), undefined, form.repeatEvery), localToday()) })}
                      </span>
                    ) : null}
                  </legend>
                  <label htmlFor="entry-recurrence-choice" className="recurrence-behavior-label">
                    <span>{t("capture.recordBehavior")}</span>
                  </label>
                  <div className="recurrence-behavior">
                    <select
                      id="entry-recurrence-choice"
                      disabled={!hasSelectedAccount}
                      value={form.recurrenceChoice}
                      onChange={(event) => updateForm("recurrenceChoice", event.target.value as DraftForm["recurrenceChoice"])}
                    >
                      <option value="current-cycle-only">{t("capture.currentCycleOnly")}</option>
                      <option value="prompt-next-cycle">{t("capture.promptNextCycle")}</option>
                      <option value="auto-record-next-cycle" disabled={!autoRecordAllowed}>{t("capture.autoRecordNextCycle")}</option>
                    </select>
                  </div>
                  {form.recurrenceChoice === "current-cycle-only" ? (
                    <p className="field-help">{t("ledger.currentCycleOnlyHint")}</p>
                  ) : (
                    <>
                      <label className="repeat-every">
                        <span>{t("repeat.howOften")}</span>
                        <select value={form.repeatEvery ?? "month"} onChange={(event) => updateForm("repeatEvery", event.target.value as RepeatEvery)}><RepeatEveryOptions /></select>
                      </label>
                      <label className="checkbox-field inline-checkbox">
                        <input
                          type="checkbox"
                          checked={form.recurrenceAmountMode === "variable"}
                          disabled={!hasSelectedAccount}
                          onChange={(event) => {
                            const variable = event.target.checked;
                            setFormError(null);
                            setSavedMessage("");
                            setForm((current) => ({
                              ...current,
                              recurrenceAmountMode: variable ? "variable" : "fixed",
                              recurrenceChoice: variable && current.recurrenceChoice === "auto-record-next-cycle" ? "prompt-next-cycle" : current.recurrenceChoice,
                            }));
                          }}
                        />
                        <span>{t("capture.amountMayVary")}</span>
                      </label>
                    </>
                  )}
                  {form.recurrenceChoice === "auto-record-next-cycle" && !autoRecordAllowed ? (
                    <p className="field-help">{t("capture.autoRecordHint")}</p>
                  ) : null}
                </fieldset>
                </details>
              ) : null}
              {formError ? <p className="form-error full-span" role="alert">{formError}</p> : null}
              {savedMessage ? (
                <output className="form-success full-span">
                  <span>{savedMessage}{onUndoSaved ? budgetNote : null}</span>
                  {onUndoSaved ? (
                    <>
                      <button className="quiet-action" type="button" onClick={onUndoSaved}>{t("ai.undo")}</button>
                      <button className="quiet-action" type="button" onClick={onOpenLedger}>{t("capture.openLedger")}</button>
                    </>
                  ) : null}
                </output>
              ) : null}
              {hasSelectedAccount ? (
                <>
                  {showCancelChoices ? (
                    <dialog className="cancel-choice full-span" aria-label={t("capture.cancelEntryAria")} open>
                      <strong>{t("capture.cancelEntryQuestion")}</strong>
                      <div className="quick-account-actions">
                        <button className="danger-action" type="button" onClick={resetEntry}>{t("capture.discardChanges")}</button>
                        <button className="secondary-action" type="button" onClick={keepEntryAsDraft}>{t("capture.keepAsDraft")}</button>
                        <button className="quiet-action" type="button" onClick={() => setShowCancelChoices(false)}>{t("capture.continueEditing")}</button>
                      </div>
                    </dialog>
                  ) : null}
                  <div className="quick-account-actions full-span">
                    <button className="quiet-action" type="button" onClick={() => hasUnsavedChanges ? setShowCancelChoices(true) : resetEntry()}>{t("capture.cancelEntry")}</button>
                    <button className="primary-action" type="submit">{t("capture.saveRecord")}</button>
                  </div>
                </>
              ) : null}
            </form>
  );
}

function ManualLedgerPanel(props: Readonly<ManualLedgerFormProps>) {
  const { accounts, beginQuickAccountSetup, onStartWithCash, quickAccountField, quickAccountProps } = props;
  const { t } = useI18n();
  return (
    <Panel key="manual-ledger" title={t("capture.manualPanelTitle")}>
      {accounts.length === 0 ? (
        <section className="manual-empty-state" aria-label={t("capture.needAccountAria")} aria-live="polite">
          <span className="eyebrow">{t("capture.needAccountEyebrow")}</span>
          <h3>{t("capture.createFirstAccount")}</h3>
          <p>{t("capture.needAccountCopy")}</p>
          <button className="primary-action align-start" type="button" onClick={onStartWithCash}>{t("capture.startWithCash")}</button>
          <button className="quiet-action align-start" type="button" onClick={() => beginQuickAccountSetup("account")}>{t("capture.createFirstAccountAction")}</button>
        </section>
      ) : (
        <ManualLedgerForm {...props} />
      )}
      {accounts.length === 0 && quickAccountField === "account" ? (
        <QuickAccountSetup {...quickAccountProps} />
      ) : null}
    </Panel>
  );
}


// 新增 route: the voice-capture flow only (mode A 整段口說 / mode B 逐欄口說).
// Owns the custom-category list so the spoken entity policy can create a
// not-yet-existing category right before the confirmed write, mirroring the
// tools page (ADR 0012).
// Creates the not-yet-existing accounts/categories an AI suggestion carries,
// right before the confirmed write (see ADR 0012). New accounts follow the
// default-wallet convention (name as spoken, currency TWD), categories join
// the custom categories; the user can edit or delete either later in
// account/category management. Shared by the voice capture page and the
// manual capture page so both mode A and mode B flows resolve entities the
// same way.
function resolveNewEntitiesFor(
  suggestion: NewEntityCarrier,
  accounts: LocalAccount[],
  customCategories: string[],
  setCustomCategories: Dispatch<SetStateAction<string[]>>,
  onAddAccount: (account: LocalAccount) => void,
): LocalAccount[] | false {
  const created: LocalAccount[] = [];
  const newAccountNames = [suggestion.newAccount, suggestion.newTransferAccount].filter((name): name is string => Boolean(name));
  for (const name of newAccountNames) {
    if (accounts.some((account) => account.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      continue;
    }
    const account = createLocalAccount(name, "TWD", crypto.randomUUID());
    if (!account) {
      return false;
    }
    created.push(account);
    onAddAccount(account);
  }
  const newCategory = suggestion.newCategory;
  if (newCategory && !customCategories.some((category) => category.toLocaleLowerCase() === newCategory.toLocaleLowerCase())) {
    setCustomCategories((current) => [...current, newCategory]);
  }
  return created;
}

function VoiceCapturePage({
  accounts,
  records,
  onOpenLedger,
  entityPolicy,
  mode,
  onModeChange,
  customCategories,
  setCustomCategories,
  onAddAccount,
  onSaveRecord,
  onUndoSave,
  onFixRecord,
  onRemoveRecord,
  onSaveDraft,
  onImport,
  onUndoImport,
  onMoveStart,
}: Readonly<{
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  onImport: StatementImportProps["onImport"];
  onUndoImport: StatementImportProps["onUndoImport"];
  onMoveStart: StatementImportProps["onMoveStart"];
  onOpenLedger: () => void;
  entityPolicy: AiEntityPolicy;
  mode: "a" | "b";
  onModeChange: (mode: "a" | "b") => void;
  customCategories: string[];
  setCustomCategories: Dispatch<SetStateAction<string[]>>;
  onAddAccount: (account: LocalAccount) => void;
  onSaveRecord: (draft: TransactionDraft, extraAccounts?: LocalAccount[]) => string | null;
  onUndoSave: (draftIds: string[]) => void;
  onFixRecord: (id: string, to: Fix) => string | null;
  onRemoveRecord: (id: string) => void;
  onSaveDraft: (draft: TransactionDraft) => void;
}>) {
  const categories = useMemo(
    () => [...new Set([...expenseCategories, ...incomeCategories, ...customCategories])],
    [customCategories],
  );
  const history = useMemo(() => captureHistory(records), [records]);
  const usual = useMemo(() => usualEntries(records, accountsToOffer(accounts), localToday()), [records, accounts]);

  const resolveNewEntities = (suggestion: NewEntityCarrier): LocalAccount[] | false =>
    resolveNewEntitiesFor(suggestion, accounts, customCategories, setCustomCategories, onAddAccount);

  // Someone who has no account yet can still say a sentence: the first save
  // creates a cash account, marked as new on the entry before they confirm.
  const starting = accounts.length === 0;
  const [withStatement, setWithStatement] = useState(() => window.location.hash === "#statement");
  const { state: authState, identities } = useAuth();

  if (withStatement) {
    return (
      <section className="capture-layout">
        <button className="quiet-action statement-back" type="button" onClick={() => { window.history.replaceState(null, "", window.location.pathname); setWithStatement(false); }}>{t("statement.back")}</button>
        <StatementImport accounts={accounts} records={records} categories={categories} onAddAccount={onAddAccount} onImport={onImport} onUndoImport={onUndoImport} onMoveStart={onMoveStart} onOpenLedger={onOpenLedger} signInEmail={authState === "signed-in" ? googleAddress(identities) : ""} />
      </section>
    );
  }

  return (
    <section className="capture-layout">
      <AiLedgerPanel
        accounts={accounts}
        categories={categories}
        defaultAccount={starting ? t("capture.starterAccount") : defaultCaptureAccount(accountsToOffer(accounts), records)}
        history={history}
        records={records}
        usual={usual}
        onOpenLedger={onOpenLedger}
        entityPolicy={starting ? { ...entityPolicy, account: "auto" } : entityPolicy}
        mode={mode}
        onModeChange={onModeChange}
        onResolveNewEntities={resolveNewEntities}
        onSaveRecord={onSaveRecord}
        onUndoSave={onUndoSave}
        onFixRecord={onFixRecord}
        onRemoveRecord={onRemoveRecord}
        balanceOf={balanceReader(accounts, records)}
        onSaveDraft={onSaveDraft}
      />
      <button className="quiet-action statement-entry" type="button" onClick={() => setWithStatement(true)}>{t("statement.heading")}</button>
    </section>
  );
}

function CapturePage({
  records,
  accounts,
  aiEntityPolicy,
  navigate,
  draftToEdit,
  onDiscardDraft,
  onFinishDraftEdit,
  customCategories,
  setCustomCategories,
  onAddAccount,
  onSaveInitialFunding,
  onSaveRecord,
  onUndoSave,
  onFixRecord,
  onRemoveRecord,
  onSaveDraft,
  meals,
  onSaveMeal,
  onDeleteMeal,
  scans,
  onSaveScans,
  onUpdateScan,
  uploadQueue,
  mediaPreviewUrls,
  onQueueUploads,
  onClearUploads,
}: Readonly<{
  records: LocalLedgerRecord[];
  accounts: LocalAccount[];
  aiEntityPolicy: AiEntityPolicy;
  navigate: (item: NavItem) => void;
  draftToEdit: TransactionDraft | null;
  onDiscardDraft: (id: string) => void;
  onFinishDraftEdit: () => void;
  customCategories: string[];
  setCustomCategories: Dispatch<SetStateAction<string[]>>;
  onAddAccount: (account: LocalAccount) => void;
  onSaveInitialFunding: (account: LocalAccount, draft: TransactionDraft) => boolean;
  onSaveRecord: (draft: TransactionDraft, extraAccounts?: LocalAccount[]) => string | null;
  onUndoSave: (draftIds: string[]) => void;
  onFixRecord: (id: string, to: Fix) => string | null;
  onRemoveRecord: (id: string) => void;
  onSaveDraft: (draft: TransactionDraft) => void;
  meals: MealEntry[];
  onSaveMeal: (meal: MealEntry) => void;
  onDeleteMeal: (meal: MealEntry) => void;
  scans: TemporaryScan[];
  onSaveScans: (scans: TemporaryScan[]) => void;
  onUpdateScan: (scan: TemporaryScan) => void;
  uploadQueue: UploadQueueItem[];
  mediaPreviewUrls: Record<string, string>;
  onQueueUploads: (items: UploadQueueItem[], files?: File[]) => void;
  onClearUploads: (ids: string[]) => void;
}>) {
  // Most entries come from the account used last, so the form starts there.
  const emptyForm = (): DraftForm => {
    const account = accounts.find((item) => item.name === defaultCaptureAccount(accountsToOffer(accounts), records));
    const empty = createEmptyDraftForm();
    return account ? { ...empty, account: account.name, currency: account.currency } : empty;
  };
  const [cameWithDraft] = useState(draftToEdit !== null);
  const initialForm: DraftForm = draftToEdit ? withBlankNames(draftToEdit) : emptyForm();
  const [form, setForm] = useState<DraftForm>(initialForm);
  const [guessedCategory, setGuessedCategory] = useState("");
  const [cleanForm, setCleanForm] = useState<DraftForm>(initialForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [showCancelChoices, setShowCancelChoices] = useState(false);
  const [quickAccountField, setQuickAccountField] = useState<QuickAccountField | null>(null);
  const [quickAccountName, setQuickAccountName] = useState("");
  const [quickAccountCurrency, setQuickAccountCurrency] = useState("TWD");
  const [quickAccountType, setQuickAccountType] = useState("cash");
  const [quickAccountAllowNegative, setQuickAccountAllowNegative] = useState(true);
  const [quickAccountBalance, setQuickAccountBalance] = useState("");
  const [quickAccountBalanceDate, setQuickAccountBalanceDate] = useState(localToday());
  const [quickAccountError, setQuickAccountError] = useState("");
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [quickCategoryName, setQuickCategoryName] = useState("");
  const [quickCategoryError, setQuickCategoryError] = useState("");
  const [customSources, setCustomSources] = useState<string[]>(readStoredSources);
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [quickSourceName, setQuickSourceName] = useState("");
  const [quickSourceError, setQuickSourceError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [captureIntent, setCaptureIntent] = useState<CaptureIntent>("manual-ledger");
  const [attachmentError, setAttachmentError] = useState("");
  const {
    mealOccurredAt,
    setMealOccurredAt,
    mealNote,
    setMealNote,
    mealPhotoFiles,
    mealError,
    setMealError,
    mealSavedMessage,
    isCameraOpen,
    cameraError,
    cameraVideoRef,
    appendMealPhotos,
    removeMealPhoto,
    stopCamera,
    openCamera,
    captureCameraPhoto,
    handleMealSubmit,
  } = useMealCapture(onSaveMeal, onQueueUploads);
  const { scanError, addScans } = useScanCapture(captureIntent, onSaveScans, onQueueUploads);
  // The receipt being typed in by hand, shown above the form until it is saved.
  // The entry just saved and what the form held, for 復原.
  const [lastSaved, setLastSaved] = useState<{ id: string; form: DraftForm } | null>(null);
  const [referenceScanId, setReferenceScanId] = useState<string | null>(null);
  const waitingScans = (intent: CaptureIntent) => scans.filter((scan) => scan.intent === intent && (scan.state === "temporary" || scan.state === "retained")).length;
  const referenceScan = scans.find((scan) => scan.id === referenceScanId && (scan.state === "temporary" || scan.state === "retained")) ?? null;
  const removeScan = (scan: TemporaryScan) => {
    onUpdateScan(discardTemporaryScan(scan));
    onClearUploads(uploadQueue.filter((item) => item.id === scan.id && item.status !== "uploaded").map((item) => item.id));
  };
  const hasUnsavedChanges = JSON.stringify(form) !== JSON.stringify(cleanForm);

  const addAttachments = (files: File[]) => {
    setAttachmentError("");
    if (files.length === 0) return;
    const mediaValidation = validateMediaBatch(files);
    if (!mediaValidation.ok) {
      setAttachmentError(mediaValidation.error ?? t("attach.overLimit"));
      return;
    }
    onQueueUploads(queueUploadFiles(files, `attachment-${crypto.randomUUID()}`, "attachment"), files);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(sourcesStorageKey, JSON.stringify(customSources));
    } catch {
      // Source persistence is best effort while the account and record stores remain local-first.
    }
  }, [customSources]);

  const actionIcons = {
    "manual-ledger": Banknote,
    "ai-ledger": Sparkles,
    "scan-invoice": ReceiptText,
    "scan-receipt": ReceiptText,
    "record-meal": ImagePlus,
    "attach-photo": Upload,
  } satisfies Record<CaptureIntent, LucideIcon>;
  const selectedCaptureAction = captureIntents.find((action) => action.id === captureIntent) ?? captureIntents[0];

  const updateForm = (field: keyof DraftForm, value: string) => {
    setFormError(null);
    setSavedMessage("");
    if (field === "category") setGuessedCategory("");
    const patch: Partial<DraftForm> = { [field]: value };
    // A category the user chose stays; only an empty one, or an earlier guess, follows the words.
    if (form.kind === "expense" && (field === "itemName" || field === "counterparty") && (!form.category || form.category === guessedCategory)) {
      const guess = guessCategory(field === "itemName" ? value : form.itemName, field === "counterparty" ? value : form.counterparty, { categories: expenseCategories.concat(customCategories), history: aiHistory, hour: new Date().getHours() });
      setGuessedCategory(guess);
      patch.category = guess;
    }
    setForm((current) => ({ ...current, ...patch }));
  };

  const isTransfer = form.kind === "transfer";
  const needsCategory = form.kind === "expense" || form.kind === "income" || form.kind === "refund";
  const counterpartyLabel = counterpartyLabelForKind(form.kind);
  const needsCounterparty = form.kind === "expense" || form.kind === "income" || form.kind === "refund" || form.kind === "fund-addition";
  const isUnresolvedExpense = form.kind === "unresolved-expense";
  const hasSelectedAccount = accounts.some((account) => account.name === form.account);
  const categoryOptions = (form.kind === "income" ? incomeCategories : expenseCategories).concat(customCategories);
  const aiCategories = [...new Set([...expenseCategories, ...incomeCategories, ...customCategories])];
  const aiHistory = useMemo(() => captureHistory(records), [records]);

  // Creates the not-yet-existing accounts/categories an AI suggestion carries,
  // right before the confirmed write (see ADR 0012). New accounts follow the
  // default-wallet convention (name as spoken, currency TWD), categories join
  // the custom categories; the user can edit or delete either later in
  // account/category management.
  const resolveNewEntities = (suggestion: NewEntityCarrier): LocalAccount[] | false =>
    resolveNewEntitiesFor(suggestion, accounts, customCategories, setCustomCategories, onAddAccount);
  const sourceOptions = useMemo(
    () => [...new Set([...customSources, ...records.filter((record) => record.kind === "income" || record.kind === "fund-addition").map((record) => record.counterparty).filter(Boolean)])],
    [customSources, records],
  );
  const refundableRecords = records.filter((record) => record.kind === "expense" && record.recordState !== "voided");
  const merchantSuggestions = suggestFromHistory("counterparty", form, records, accounts);
  const itemSuggestions = suggestFromHistory("itemName", form, records, accounts);
  const selectedRefundIds = selectedRefundIdsFor(form);
  const selectedRefundRecords = refundableRecords.filter((record) => selectedRefundIds.includes(record.id));
  const selectedRefundHasDifferentCurrency = selectedRefundRecords.some((record) => record.currency !== form.currency);
  const linkedRefundAmount = refundableAmount(selectedRefundRecords, form.currency, records);
  const refundDifferenceNeedsClassification = Boolean(
    form.kind === "refund"
      && selectedRefundRecords.length > 0
      && (selectedRefundHasDifferentCurrency || Number(form.amount) > linkedRefundAmount),
  );
  const refundDifferenceLabel = selectedRefundHasDifferentCurrency ? t("capture.exchangeDifference") : t("capture.excessHandling");
  const supportsRecurrence = form.kind === "expense" || form.kind === "income" || form.kind === "transfer";
  const autoRecordAllowed = canAutoRecordNextCycle(form, accounts);

  const selectSourceAccount = (name: string) => {
    const account = accounts.find((item) => item.name === name);
    setForm((current) => {
      const currentDestination = accounts.find((item) => item.name === current.transferAccount);
      const shouldClearDestination = current.transferMode === "same-currency"
        && Boolean(account && currentDestination && account.currency !== currentDestination.currency);

      return {
        ...current,
        account: name,
        currency: account?.currency ?? current.currency,
        transferAccount: shouldClearDestination ? "" : current.transferAccount,
      };
    });
  };

  const selectDestinationAccount = (name: string) => {
    const account = accounts.find((item) => item.name === name);
    setForm((current) => ({
      ...current,
      transferAccount: name,
      destinationCurrency: account?.currency ?? current.destinationCurrency,
    }));
  };

  const selectFeeAccount = (name: string) => {
    const account = accounts.find((item) => item.name === name);
    setForm((current) => ({ ...current, feeAccount: name, feeCurrency: account?.currency ?? current.feeCurrency }));
  };

  const setTransferMode = (transferMode: DraftForm["transferMode"]) => {
    setForm((current) => {
      const sourceAccount = accounts.find((account) => account.name === current.account);
      const destinationAccount = accounts.find((account) => account.name === current.transferAccount);
      const shouldClearDestination = transferMode === "same-currency"
        && Boolean(sourceAccount && destinationAccount && sourceAccount.currency !== destinationAccount.currency);

      return {
        ...current,
        transferMode,
        transferAccount: shouldClearDestination ? "" : current.transferAccount,
      };
    });
  };

  const startWithCash = () => {
    const account = createLocalAccount(t("capture.starterAccount"), "TWD", crypto.randomUUID(), "cash");
    if (!account) return;
    onAddAccount(account);
    setForm((current) => ({ ...current, account: account.name, currency: account.currency }));
  };

  const beginQuickAccountSetup = (field: QuickAccountField) => {
    setQuickAccountField(field);
    setQuickAccountName("");
    setQuickAccountType("cash");
    setQuickAccountAllowNegative(true);
    setQuickAccountBalance("");
    setQuickAccountBalanceDate(localToday());
    setQuickAccountError("");
  };

  const selectRefunded = (ids: string[]) => {
    setFormError(null);
    setSavedMessage("");
    const chosen = refundableRecords.filter((record) => ids.includes(record.id));
    const before = refundableAmount(selectedRefundRecords, form.currency, records);
    const total = refundableAmount(chosen, form.currency, records);
    const suggested = total > 0 ? String(total) : "";
    setForm((current) => ({
      ...current,
      refundLinkedRecordId: ids[0] ?? "",
      refundLinkedRecordIds: ids,
      category: current.category || chosen[0]?.category || "",
      // An amount the user typed stays; one that was filled in follows the choice.
      amount: !current.amount || Number(current.amount) === before ? suggested : current.amount,
      counterparty: current.counterparty || (current.refundSubtype === "refund" && chosen[0] ? recordMerchant(chosen[0]) || recordTitle(chosen[0]) : ""),
    }));
  };

  // A shop gives back its own sale, but a friend is someone else.
  const setRefundSubtype = (refundSubtype: DraftForm["refundSubtype"]) => {
    const shop = selectedRefundRecords[0] ? recordMerchant(selectedRefundRecords[0]) || recordTitle(selectedRefundRecords[0]) : "";
    setForm((current) => {
      const cleared = current.counterparty === shop ? "" : current.counterparty;
      return { ...current, refundSubtype, counterparty: refundSubtype === "payback" ? cleared : current.counterparty || shop };
    });
  };

  const setRecordKind = (kind: DraftForm["kind"]) => {
    setForm((current) => ({ ...current, kind, category: "" }));
    setIsAddingCategory(false);
  };

  const addQuickCategory = () => {
    const category = quickCategoryName.trim();

    if (!category) {
      setQuickCategoryError(t("settings.categoryNameRequired"));
      return;
    }

    if (categoryOptions.some((item) => item.toLocaleLowerCase() === category.toLocaleLowerCase())) {
      setQuickCategoryError(t("settings.categoryExists"));
      return;
    }

    setCustomCategories((current) => [...current, category]);
    setForm((current) => ({ ...current, category }));
    setQuickCategoryName("");
    setQuickCategoryError("");
    setIsAddingCategory(false);
  };

  const addQuickSource = () => {
    const source = quickSourceName.trim();

    if (!source) {
      setQuickSourceError(t("settings.sourceNameRequired"));
      return;
    }

    if (sourceOptions.some((item) => item.toLocaleLowerCase() === source.toLocaleLowerCase())) {
      setQuickSourceError(t("settings.sourceExists"));
      return;
    }

    setCustomSources((current) => [...current, source]);
    setForm((current) => ({ ...current, counterparty: source }));
    setQuickSourceName("");
    setQuickSourceError("");
    setIsAddingSource(false);
  };

  const applySuggestion = (patch: HistorySuggestion["patch"]) => {
    setFormError(null);
    setSavedMessage("");
    setForm((current) => ({ ...current, ...patch }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    // The type already says why the money came back, so a reason is extra.
    const reason = form.refundReason.trim() || t(form.refundSubtype === "payback" ? "capture.friendPayback" : "capture.storeRefund");
    const nextDraft = createTransactionDraft(form.kind === "refund" ? { ...form, refundReason: reason } : form, draftId(), accounts);

    if (!nextDraft) {
      setFormError(t("ledger.fillRequired"));
      return;
    }

    if (refundDifferenceNeedsClassification && form.refundExcessHandling === "unclassified") {
      setFormError(t("ledger.classifyRefundFirst"));
      return;
    }

    const saveReason = onSaveRecord(nextDraft);
    if (saveReason !== null) {
      setFormError(saveReason);
      return;
    }

    const nextCleanForm: DraftForm = {
      ...form,
      // The next thing is rarely of the same kind, and a leftover one files it wrongly.
      category: "",
      counterparty: "",
      counterpartyMissing: false,
      itemName: "",
      itemNameMissing: false,
      transferAccount: "",
      amount: "",
      destinationAmount: "",
      feeEnabled: false,
      feeAccount: "",
      feeAmount: "",
      feeCategory: "",
      refundReason: "",
      refundSubtype: "refund",
      refundLinkedRecordId: "",
      refundLinkedRecordIds: [],
      refundExcessHandling: "unclassified",
      recurrenceChoice: "current-cycle-only",
      recurrenceAmountMode: "fixed",
      reason: "",
      periodStart: "",
      periodEnd: "",
    };
    // A temporary receipt has done its job once its record is in the ledger; one
    // the user chose to keep stays.
    if (referenceScan?.state === "temporary") removeScan(referenceScan);
    setReferenceScanId(null);
    setSavedMessage(t("ledger.savedMessage"));
    setLastSaved({ id: nextDraft.id, form });
    setForm(nextCleanForm);
    setCleanForm(nextCleanForm);
    if (draftToEdit) {
      onDiscardDraft(draftToEdit.id);
      onFinishDraftEdit();
    }
    setShowCancelChoices(false);
  };

  const undoSaved = () => {
    if (!lastSaved) return;
    onUndoSave([lastSaved.id]);
    setForm(lastSaved.form);
    setLastSaved(null);
    setSavedMessage(t("ai.undone"));
  };

  const resetEntry = () => {
    const nextForm = emptyForm();
    setForm(nextForm);
    setCleanForm(nextForm);
    setFormError(null);
    setSavedMessage(t("ledger.cancelledMessage"));
    setLastSaved(null);
    setShowCancelChoices(false);
    if (draftToEdit) onFinishDraftEdit();
  };

  const keepEntryAsDraft = () => {
    // Kept changes replace the draft they were made to.
    if (draftToEdit) onDiscardDraft(draftToEdit.id);
    onSaveDraft({ ...normalizeDraftForm(form), id: draftId() });
    resetEntry();
    setSavedMessage(t("ai.savedToQueue"));
  };

  const addQuickAccount = () => {
    if (!quickAccountField) {
      return;
    }

    const account = createLocalAccount(quickAccountName, quickAccountCurrency, crypto.randomUUID(), quickAccountType, quickAccountAllowNegative);

    if (!account) {
      setQuickAccountError(t("capture.quickAccountNameRequired"));
      return;
    }

    if (accounts.some((item) => item.name.toLocaleLowerCase() === account.name.toLocaleLowerCase())) {
      setQuickAccountError(t("capture.quickAccountDuplicate"));
      return;
    }

    const initialBalance = quickAccountBalance.trim();
    const initialBalanceAmount = Number(initialBalance);
    if (initialBalance && (!Number.isFinite(initialBalanceAmount) || initialBalanceAmount < 0)) {
      setQuickAccountError(t("capture.quickAccountBalanceInvalid"));
      return;
    }

    if (hasPositiveInitialBalance(initialBalance)) {
      const draft = createInitialFundingDraft({
        account: account.name,
        amount: initialBalance,
        currency: account.currency,
        date: quickAccountBalanceDate,
      }, `fund-${account.id}`);

      if (!draft || !onSaveInitialFunding(account, draft)) {
        setQuickAccountError(t("capture.quickAccountFundingInvalid"));
        return;
      }
    }

    onAddAccount(account);
    if (quickAccountField === "account") {
      setForm((current) => ({ ...current, account: account.name, currency: account.currency }));
    } else if (quickAccountField === "transferAccount") {
      setForm((current) => ({ ...current, transferAccount: account.name, destinationCurrency: account.currency }));
    } else {
      setForm((current) => ({ ...current, feeAccount: account.name, feeCurrency: account.currency }));
    }
    setQuickAccountField(null);
    setQuickAccountName("");
    setQuickAccountType("cash");
    setQuickAccountAllowNegative(true);
    setQuickAccountBalance("");
    setQuickAccountBalanceDate(localToday());
    setQuickAccountError("");
  };

  const setTimePrecision = (timePrecision: DraftForm["timePrecision"]) => {
    setForm((current) => ({
      ...current,
      timePrecision,
      date: timePrecision === "day" ? current.date : "",
      periodStart: timePrecision === "day" ? "" : current.periodStart,
      periodEnd: timePrecision === "day" ? "" : current.periodEnd,
    }));
  };

  const setMonthRange = (month: string) => {
    const range = monthToPeriodRange(month);
    if (!range) {
      setForm((current) => ({ ...current, periodStart: "", periodEnd: "" }));
      return;
    }

    setForm((current) => ({
      ...current,
      ...range,
    }));
  };

  const quickAccountProps: React.ComponentProps<typeof QuickAccountSetup> = {
    accountName: quickAccountName,
    currency: quickAccountCurrency,
    accountType: quickAccountType,
    allowNegativeBalance: quickAccountAllowNegative,
    initialBalance: quickAccountBalance,
    initialBalanceDate: quickAccountBalanceDate,
    error: quickAccountError,
    onAccountNameChange: (value) => { setQuickAccountName(value); setQuickAccountError(""); },
    onCurrencyChange: setQuickAccountCurrency,
    onAccountTypeChange: setQuickAccountType,
    onAllowNegativeBalanceChange: setQuickAccountAllowNegative,
    onInitialBalanceChange: (value) => { setQuickAccountBalance(value); setQuickAccountError(""); },
    onInitialBalanceDateChange: (value) => { setQuickAccountBalanceDate(value); setQuickAccountError(""); },
    onConfirm: addQuickAccount,
    onCancel: () => { setQuickAccountField(null); setQuickAccountBalance(""); setQuickAccountBalanceDate(localToday()); setQuickAccountError(""); },
  };

  const manualLedgerProps: ManualLedgerFormProps = {
    form,
    accounts,
    hasSelectedAccount,
    isUnresolvedExpense,
    isTransfer,
    needsCategory,
    categoryOptions,
    needsCounterparty,
    counterpartyLabel,
    sourceOptions,
    refundableRecords,
    selectRefunded,
    setRefundSubtype,
    selectedRefundIds,
    selectedRefundHasDifferentCurrency,
    refundDifferenceNeedsClassification,
    refundDifferenceLabel,
    merchantSuggestions,
    itemSuggestions,
    supportsRecurrence,
    autoRecordAllowed,
    hasUnsavedChanges,
    showCancelChoices,
    formError,
    savedMessage,
    onUndoSaved: savedMessage && lastSaved ? undoSaved : null,
    budgetNote: <BudgetNote records={records} />,
    onOpenLedger: () => navigate(navItemFor("ledger")),
    quickAccountField,
    quickAccountProps,
    isAddingCategory,
    quickCategoryName,
    quickCategoryError,
    isAddingSource,
    quickSourceName,
    quickSourceError,
    setForm,
    setFormError,
    setSavedMessage,
    updateForm,
    handleSubmit,
    beginQuickAccountSetup,
    onStartWithCash: startWithCash,
    setTimePrecision,
    setMonthRange,
    selectSourceAccount,
    selectDestinationAccount,
    selectFeeAccount,
    setTransferMode,
    setRecordKind,
    applySuggestion,
    setIsAddingCategory,
    setQuickCategoryName,
    setQuickCategoryError,
    addQuickCategory,
    setIsAddingSource,
    setQuickSourceName,
    setQuickSourceError,
    addQuickSource,
    resetEntry,
    keepEntryAsDraft,
    setShowCancelChoices,
  };

  return (
    <section className="capture-layout">
      {/* Someone who came to finish a draft or a refund has already chosen. */}
      {draftToEdit || (cameWithDraft && lastSaved && savedMessage) ? null : (
        <CaptureStartPanel
          captureIntent={captureIntent}
          selectedCaptureAction={selectedCaptureAction}
          actionIcons={actionIcons}
          onSelectIntent={setCaptureIntent}
          waiting={{ "scan-invoice": waitingScans("scan-invoice"), "scan-receipt": waitingScans("scan-receipt") }}
        />
      )}
      {captureIntent === "manual-ledger" && referenceScan ? <ReferencePhoto scan={referenceScan} url={mediaPreviewUrls[referenceScan.id]} onClose={() => setReferenceScanId(null)} /> : null}
      <CaptureIntentPanel
        captureIntent={captureIntent}
        manualLedgerProps={manualLedgerProps}
        mealProps={{
          mealOccurredAt,
          mealNote,
          mealPhotoFiles,
          mealError,
          mealSavedMessage,
          isCameraOpen,
          cameraError,
          cameraVideoRef,
          meals,
          previewUrls: mediaPreviewUrls,
          onMealTimeChange: (value) => { setMealOccurredAt(value); setMealError(""); },
          onMealNoteChange: setMealNote,
          onAppendPhotos: appendMealPhotos,
          onRemovePhoto: removeMealPhoto,
          onDeleteMeal,
          onOpenCamera: openCamera,
          onCapturePhoto: captureCameraPhoto,
          onStopCamera: stopCamera,
          onSubmit: handleMealSubmit,
        }}
        scanProps={{
          captureIntent: captureIntent === "scan-invoice" || captureIntent === "scan-receipt" ? captureIntent : "scan-receipt",
          scanError,
          scans,
          uploadQueue,
          previewUrls: mediaPreviewUrls,
          onAddScans: addScans,
          onRecordFromScan: (scan) => {
            setReferenceScanId(scan.id);
            setSavedMessage("");
            setCaptureIntent("manual-ledger");
          },
          onUpdateScan,
          onRemoveScan: removeScan,
        }}
        attachmentProps={{
          attachmentError,
          uploadQueue,
          previewUrls: mediaPreviewUrls,
          onAddPhotos: addAttachments,
          onClearUploads,
        }}
        aiProps={{
          accounts,
          categories: aiCategories,
          defaultAccount: defaultCaptureAccount(accountsToOffer(accounts), records),
          history: aiHistory,
          records,
          entityPolicy: aiEntityPolicy,
          onResolveNewEntities: resolveNewEntities,
          onSaveRecord,
          onUndoSave,
          onFixRecord,
          onRemoveRecord,
          balanceOf: balanceReader(accounts, records),
          onSaveDraft,
          onApplyToForm: (suggestion) => {
            const form = buildPrefillForm(suggestion.input, accounts, aiCategories, localToday());
            setForm(form);
            setCleanForm(form);
            setFormError(null);
            setSavedMessage("");
            setCaptureIntent("manual-ledger");
          },
        }}
       />
    </section>
  );
}

type CaptureIntentPanelProps = {
  captureIntent: CaptureIntent;
  manualLedgerProps: React.ComponentProps<typeof ManualLedgerPanel>;
  mealProps: React.ComponentProps<typeof MealCapturePanel>;
  scanProps: React.ComponentProps<typeof ScanCapturePanel>;
  attachmentProps: React.ComponentProps<typeof AttachmentCapturePanel>;
  aiProps: React.ComponentProps<typeof AiLedgerPanel>;
};

function CaptureIntentPanel({ captureIntent, manualLedgerProps, mealProps, scanProps, attachmentProps, aiProps }: Readonly<CaptureIntentPanelProps>) {
  if (captureIntent === "manual-ledger") {
    return <ManualLedgerPanel {...manualLedgerProps} />;
  }
  if (captureIntent === "ai-ledger") {
    return <AiLedgerPanel {...aiProps} />;
  }
  if (captureIntent === "record-meal") {
    return <MealCapturePanel {...mealProps} />;
  }
  if (captureIntent === "scan-invoice" || captureIntent === "scan-receipt") {
    return <ScanCapturePanel {...scanProps} />;
  }
  return <AttachmentCapturePanel {...attachmentProps} />;
}

function TransferFields({
  form,
  accounts,
  quickAccountField,
  quickAccountProps,
  onBeginQuickAccountSetup,
  onSelectDestinationAccount,
  onSetTransferMode,
}: Readonly<{
  form: DraftForm;
  accounts: LocalAccount[];
  quickAccountField: QuickAccountField | null;
  quickAccountProps: React.ComponentProps<typeof QuickAccountSetup>;
  onBeginQuickAccountSetup: (field: QuickAccountField) => void;
  onSelectDestinationAccount: (name: string) => void;
  onSetTransferMode: (mode: DraftForm["transferMode"]) => void;
}>) {
  return (
    <>
      <TransferModeField transferMode={form.transferMode} onSetTransferMode={onSetTransferMode} />
      <TransferDestinationField form={form} accounts={accounts} quickAccountField={quickAccountField} quickAccountProps={quickAccountProps} onBeginQuickAccountSetup={onBeginQuickAccountSetup} onSelectDestinationAccount={onSelectDestinationAccount} />
    </>
  );
}

function TransferModeField({ transferMode, onSetTransferMode }: Readonly<{ transferMode: DraftForm["transferMode"]; onSetTransferMode: (mode: DraftForm["transferMode"]) => void }>) {
  const { t } = useI18n();
  return <section className="transfer-mode full-span" aria-label={t("capture.transferTypeAria")}><fieldset className="segmented-fieldset"><legend>{t("capture.transferTypeLegend")}</legend><div className="segmented-control">{(["same-currency", "cross-currency"] as const).map((mode) => <label className={transferMode === mode ? "active" : ""} key={mode}><input checked={transferMode === mode} name="transfer-mode" type="radio" value={mode} onChange={() => onSetTransferMode(mode)} /><span>{mode === "same-currency" ? t("capture.sameCurrency") : t("capture.crossCurrency")}</span></label>)}</div></fieldset></section>;
}

function TransferDestinationField({ form, accounts, quickAccountField, quickAccountProps, onBeginQuickAccountSetup, onSelectDestinationAccount }: Readonly<{ form: DraftForm; accounts: LocalAccount[]; quickAccountField: QuickAccountField | null; quickAccountProps: React.ComponentProps<typeof QuickAccountSetup>; onBeginQuickAccountSetup: (field: QuickAccountField) => void; onSelectDestinationAccount: (name: string) => void }>) {
  const { t } = useI18n();
  return <div className="form-field"><label htmlFor="entry-destination-account"><span>{t("capture.destinationAccount")}</span></label><div className="field-control-row"><select id="entry-destination-account" required disabled={accounts.length < 2} value={form.transferAccount} onChange={(event) => onSelectDestinationAccount(event.target.value)}><option value="">{accounts.length < 2 ? t("capture.addAnotherAccount") : t("capture.selectDestinationAccount")}</option>{accountsToOffer(accounts, form.transferAccount).filter((account) => account.name !== form.account && (form.transferMode !== "same-currency" || account.currency === form.currency)).map((account) => <option key={account.id} value={account.name}>{accountOption(account)}</option>)}</select><button className="icon-button" type="button" aria-label={t("capture.addDestinationAccount")} title={t("capture.addDestinationAccount")} onClick={() => onBeginQuickAccountSetup("transferAccount")}><Plus size={18} aria-hidden="true" /></button></div>{accounts.length < 2 ? <p className="field-help">{t("capture.transferNeedsTwo")}</p> : null}{quickAccountField === "transferAccount" ? <QuickAccountSetup {...quickAccountProps} /> : null}</div>;
}

function FeeFields({
  form,
  accounts,
  quickAccountField,
  quickAccountProps,
  onBeginQuickAccountSetup,
  onSelectFeeAccount,
  onUpdateForm,
}: Readonly<{
  form: DraftForm;
  accounts: LocalAccount[];
  quickAccountField: QuickAccountField | null;
  quickAccountProps: React.ComponentProps<typeof QuickAccountSetup>;
  onBeginQuickAccountSetup: (field: QuickAccountField) => void;
  onSelectFeeAccount: (name: string) => void;
  onUpdateForm: (field: keyof DraftForm, value: string) => void;
}>) {
  const { t } = useI18n();
  return (
    <>
      <FeeAccountField form={form} accounts={accounts} quickAccountField={quickAccountField} quickAccountProps={quickAccountProps} onBeginQuickAccountSetup={onBeginQuickAccountSetup} onSelectFeeAccount={onSelectFeeAccount} />
      <AmountField id="entry-fee-amount" label={t("field.feeAmount")} value={form.feeAmount} currency={form.feeCurrency} onChange={(value) => onUpdateForm("feeAmount", value)} />
      <label><span>{t("field.feeCategory")}</span><input value={form.feeCategory} onChange={(event) => onUpdateForm("feeCategory", event.target.value)} placeholder={t("capture.merchantPlaceholder")} /></label>
    </>
  );
}

function FeeAccountField({ form, accounts, quickAccountField, quickAccountProps, onBeginQuickAccountSetup, onSelectFeeAccount }: Readonly<{ form: DraftForm; accounts: LocalAccount[]; quickAccountField: QuickAccountField | null; quickAccountProps: React.ComponentProps<typeof QuickAccountSetup>; onBeginQuickAccountSetup: (field: QuickAccountField) => void; onSelectFeeAccount: (name: string) => void }>) {
  const { t } = useI18n();
  return <div className="form-field"><label htmlFor="entry-fee-account"><span>{t("field.feeAccount")}</span></label><div className="field-control-row"><select id="entry-fee-account" value={form.feeAccount} onChange={(event) => onSelectFeeAccount(event.target.value)}><option value="">{t("capture.selectFeeAccount")}</option>{accountsToOffer(accounts, form.feeAccount).map((account) => <option key={account.id} value={account.name}>{accountOption(account)}</option>)}</select><button className="icon-button" type="button" aria-label={t("capture.addFeeAccount")} title={t("capture.addFeeAccount")} onClick={() => onBeginQuickAccountSetup("feeAccount")}><Plus size={18} aria-hidden="true" /></button></div>{quickAccountField === "feeAccount" ? <QuickAccountSetup {...quickAccountProps} /> : null}</div>;
}

type AccountSetupPanelProps = {
  accounts: LocalAccount[];
  onEdit: (account: LocalAccount) => void;
  balances: ReturnType<typeof calculateAccountBalances>;
  records: LocalLedgerRecord[];
  accountName: string;
  accountCurrency: string;
  accountType: string;
  allowNegativeBalance: boolean;
  balanceMode: "zero" | "current";
  balance: string;
  balanceDate: string;
  accountError: string;
  onAccountNameChange: (value: string) => void;
  onAccountCurrencyChange: (value: string) => void;
  onAccountTypeChange: (value: string) => void;
  onAllowNegativeBalanceChange: (value: boolean) => void;
  onBalanceModeChange: (value: "zero" | "current") => void;
  onBalanceChange: (value: string) => void;
  onBalanceDateChange: (value: string) => void;
  onReopenOnboarding: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

type AccountSetupFormProps = Omit<AccountSetupPanelProps, "accounts" | "onEdit" | "balances" | "records" | "onReopenOnboarding">;

function AccountSetupForm({
  accountName, accountCurrency, accountType, allowNegativeBalance, balanceMode, balance, balanceDate, accountError,
  onAccountNameChange, onAccountCurrencyChange, onAccountTypeChange, onAllowNegativeBalanceChange, onBalanceModeChange,
  onBalanceChange, onBalanceDateChange, onSubmit,
}: Readonly<AccountSetupFormProps>) {
  const { t } = useI18n();
  return (
    <form className="draft-form account-setup-form" noValidate onSubmit={onSubmit}>
      <label><span>{t("field.accountName")}</span><input required pattern=".*\S.*" value={accountName} onChange={(event) => onAccountNameChange(event.target.value)} placeholder={t("capture.dailyWalletPlaceholder")} /></label>
      <label><span>{t("field.currency")}</span><select value={accountCurrency} onChange={(event) => onAccountCurrencyChange(event.target.value)}><option value="TWD">TWD</option><option value="JPY">JPY</option><option value="USD">USD</option></select></label>
      <label><span>{t("field.accountType")}</span><select value={accountType} onChange={(event) => onAccountTypeChange(event.target.value)}><option value="cash">{t("field.accountTypeCash")}</option><option value="bank">{t("field.accountTypeBank")}</option><option value="card">{t("field.accountTypeCard")}</option><option value="wallet">{t("field.accountTypeWallet")}</option><option value="other">{t("field.accountTypeOther")}</option></select></label>
      <label className="checkbox-row"><input type="checkbox" checked={allowNegativeBalance} onChange={(event) => onAllowNegativeBalanceChange(event.target.checked)} /><span>{t("capture.allowNegativeBalance")}</span></label>
      <fieldset className="starting-balance-fieldset">
        <legend>{t("field.initialBalance")}</legend>
        <label className="radio-row"><input type="radio" checked={balanceMode === "zero"} onChange={() => onBalanceModeChange("zero")} /> <span>{t("capture.startFromZero")}</span></label>
        <label className="radio-row"><input type="radio" checked={balanceMode === "current"} onChange={() => onBalanceModeChange("current")} /> <span>{t("capture.enterCurrentBalance")}</span></label>
      </fieldset>
      {balanceMode === "current" ? <div className="onboarding-balance-fields"><AmountField id="settings-current-balance" label={t("field.currentBalance")} required value={balance} onChange={onBalanceChange} placeholder={t("capture.balancePlaceholder")} /><label><span>{t("field.asOfDate")}</span><input required type="date" value={balanceDate} onChange={(event) => onBalanceDateChange(event.target.value)} /></label></div> : null}
      <button className="primary-action align-start" type="submit">{t("settings.addAccount")}</button>
      {accountError ? <p className="quick-account-error" role="alert">{accountError}</p> : null}
    </form>
  );
}

function AccountSetupPanel({
  accounts, balances, records, onEdit, accountName, accountCurrency, accountType, allowNegativeBalance, balanceMode, balance, balanceDate, accountError,
  onAccountNameChange, onAccountCurrencyChange, onAccountTypeChange, onAllowNegativeBalanceChange, onBalanceModeChange,
  onBalanceChange, onBalanceDateChange, onReopenOnboarding, onSubmit,
}: Readonly<AccountSetupPanelProps>) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  useEffect(() => setAdding(false), [accounts.length]);
  return (
    <Panel title={t("settings.accountPanelTitle")} eyebrow={t("settings.accountPanelEyebrow")}>
      {accounts.length > 0 ? <ul className="account-list" aria-label={t("settings.availableAccountsAria")}>{[...accountsToOffer(accounts), ...accounts.filter((account) => account.closedAt)].map((account) => <li key={account.id}><div><strong>{account.name}</strong><span>{t(`field.accountType${(account.accountType || "cash").replace(/^./, (letter) => letter.toUpperCase())}`)} · {account.currency}{account.closedAt ? ` · ${t("settings.accountClosedMark")}` : ""}</span></div><strong>{balanceText(account, balances.find((item) => item.id === account.id)?.balance ?? 0, records)}</strong><button className="quiet-action" type="button" aria-label={t("settings.editAccountTitle", { name: account.name })} onClick={() => onEdit(account)}>{t("ledger.edit")}</button></li>)}</ul> : null}
      {accounts.length > 0 && !adding ? <button className="secondary-action align-start" type="button" onClick={() => setAdding(true)}><Plus size={18} aria-hidden="true" />{t("settings.addAccount")}</button> : null}
      {accounts.length === 0 || adding ? <AccountSetupForm
        accountName={accountName}
        accountCurrency={accountCurrency}
        accountType={accountType}
        allowNegativeBalance={allowNegativeBalance}
        balanceMode={balanceMode}
        balance={balance}
        balanceDate={balanceDate}
        accountError={accountError}
        onAccountNameChange={onAccountNameChange}
        onAccountCurrencyChange={onAccountCurrencyChange}
        onAccountTypeChange={onAccountTypeChange}
        onAllowNegativeBalanceChange={onAllowNegativeBalanceChange}
        onBalanceModeChange={onBalanceModeChange}
        onBalanceChange={onBalanceChange}
        onBalanceDateChange={onBalanceDateChange}
        onSubmit={onSubmit}
      /> : null}
      {adding ? <button className="quiet-action align-start" type="button" onClick={() => setAdding(false)}>{t("settings.categoryCancel")}</button> : null}
    </Panel>
  );
}

type AccountEditProps = {
  drafts: TransactionDraft[];
  onEditAccount: (account: LocalAccount, patch: AccountPatch) => string | null;
  onRemoveAccount: (account: LocalAccount) => void;
};

function LedgerAccountsPanel({ accounts, records, drafts, onAddAccount, onEditAccount, onRemoveAccount, onSaveInitialFunding, onReopenOnboarding }: Readonly<AccountEditProps & {
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  onAddAccount: (account: LocalAccount) => void;
  onSaveInitialFunding: (account: LocalAccount, draft: TransactionDraft) => boolean;
  onReopenOnboarding: () => void;
}>) {
  const [accountName, setAccountName] = useState("");
  const [accountCurrency, setAccountCurrency] = useState("TWD");
  const [accountType, setAccountType] = useState("cash");
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(false);
  const [balanceMode, setBalanceMode] = useState<"zero" | "current">("zero");
  const [balance, setBalance] = useState("");
  const [balanceDate, setBalanceDate] = useState(localToday());
  const [accountError, setAccountError] = useState("");
  const [editing, setEditing] = useState<LocalAccount | null>(null);
  const handleAccountSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountError("");
    const account = createLocalAccount(accountName, accountCurrency, draftId(), accountType, allowNegativeBalance);

    if (!account || accounts.some((item) => item.name.toLocaleLowerCase() === account.name.toLocaleLowerCase())) {
      setAccountError(account ? t("capture.quickAccountDuplicate") : t("capture.quickAccountNameCurrencyRequired"));
      return;
    }

    if (balanceMode === "current") {
      const draft = createInitialFundingDraft({ account: account.name, amount: balance, currency: account.currency, date: balanceDate }, `fund-${account.id}`);
      if (!draft || !onSaveInitialFunding(account, draft)) {
        setAccountError(t("settings.currentBalanceInvalid"));
        return;
      }
    }

    onAddAccount(account);
    setAccountName("");
    setBalance("");
    setBalanceMode("zero");
  };

  return (
    <>
      <AccountSetupPanel
        accounts={accounts}
        onEdit={setEditing}
        balances={calculateAccountBalances(accounts, records)}
        records={records}
        accountName={accountName}
        accountCurrency={accountCurrency}
        accountType={accountType}
        allowNegativeBalance={allowNegativeBalance}
        balanceMode={balanceMode}
        balance={balance}
        balanceDate={balanceDate}
        accountError={accountError}
        onAccountNameChange={setAccountName}
        onAccountCurrencyChange={setAccountCurrency}
        onAccountTypeChange={setAccountType}
        onAllowNegativeBalanceChange={setAllowNegativeBalance}
        onBalanceModeChange={setBalanceMode}
        onBalanceChange={setBalance}
        onBalanceDateChange={setBalanceDate}
        onReopenOnboarding={onReopenOnboarding}
        onSubmit={handleAccountSubmit}
      />
      {editing ? (
        <EditorDialog title={t("settings.editAccountTitle", { name: editing.name })} onClose={() => setEditing(null)}>
          <AccountEditor
            account={editing}
            entryCount={recordsOfAccount(records, editing.id).length}
            unused={isAccountUnused(editing, records, drafts)}
            onSave={(patch) => {
              const problem = onEditAccount(editing, patch);
              if (problem === null) setEditing(null);
              return problem;
            }}
            onRemove={() => {
              onRemoveAccount(editing);
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        </EditorDialog>
      ) : null}
    </>
  );
}


type SettingsPageProps = AccountPageProps & AccountEditProps & {
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  entityPolicy: AiEntityPolicy;
  onEntityPolicyChange: (policy: AiEntityPolicy) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  deleteAction: DeleteAction;
  onDeleteActionChange: (action: DeleteAction) => void;
  negativeBalancePolicy: NegativeBalancePolicy;
  onNegativeBalancePolicyChange: (policy: NegativeBalancePolicy) => void;
  customCategories: string[];
  setCustomCategories: Dispatch<SetStateAction<string[]>>;
  // Moves the records filed under a renamed category to its new name.
  onRenameCategory: (previous: string, name: string) => void;
  onAddAccount: (account: LocalAccount) => void;
  onSaveInitialFunding: (account: LocalAccount, draft: TransactionDraft) => boolean;
  onReopenOnboarding: () => void;
  onImport: ComponentProps<typeof ImportExportPanel>["onImport"];
  onUndoImport: StatementImportProps["onUndoImport"];
  onMoveStart: StatementImportProps["onMoveStart"];
  onDraft: (entry: ImportEntry) => boolean;
  onOpenLedger: () => void;
};

type SettingsSection = "account" | "accounts" | "data" | "categories" | "preferences";

const THEME_OPTIONS: Array<{ value: ThemeMode; labelKey: string }> = [
  { value: "dark", labelKey: "settings.themeDark" },
  { value: "light", labelKey: "settings.themeLight" },
  { value: "system", labelKey: "settings.themeSystem" },
];

const DELETE_ACTION_OPTIONS: Array<{ value: DeleteAction; labelKey: string; hintKey: string }> = [
  { value: "void", labelKey: "settings.deleteVoid", hintKey: "settings.deleteVoidHint" },
  { value: "hard-delete", labelKey: "settings.deleteHard", hintKey: "settings.deleteHardHint" },
];

const NEGATIVE_BALANCE_OPTIONS: Array<{ value: NegativeBalancePolicy; labelKey: string; hintKey: string }> = [
  { value: "allow", labelKey: "settings.negativeAllow", hintKey: "settings.negativeAllowHint" },
  { value: "reject", labelKey: "settings.negativeReject", hintKey: "settings.negativeRejectHint" },
];

function SettingsPage({
  accounts,
  records,
  entityPolicy,
  onEntityPolicyChange,
  themeMode,
  onThemeModeChange,
  deleteAction,
  onDeleteActionChange,
  negativeBalancePolicy,
  onNegativeBalancePolicyChange,
  customCategories,
  setCustomCategories,
  onRenameCategory,
  drafts,
  onEditAccount,
  onRemoveAccount,
  onAddAccount,
  onSaveInitialFunding,
  onReopenOnboarding,
  onImport,
  onUndoImport,
  onMoveStart,
  onDraft,
  onOpenLedger,
  ...accountProps
}: Readonly<SettingsPageProps>) {
  const { t } = useI18n();
  const [section, setSection] = useState<SettingsSection>("account");

  const renderPreferences = () => (
    <section className="settings-section" aria-labelledby="settings-preferences-heading">
      <h2 id="settings-preferences-heading">{t("settings.preferencesTab")}</h2>
      <div className="route-stack">
        <section className="settings-preferences-block" aria-labelledby="preferences-theme-title">
          <p className="eyebrow">{t("settings.appearanceEyebrow")}</p>
          <h2 id="preferences-theme-title">{t("settings.themeTitle")}</h2>
          <ChoiceGroup name="theme" legend={t("settings.themeLegend")} options={THEME_OPTIONS} value={themeMode} onChange={onThemeModeChange} />
        </section>
        <section className="settings-preferences-block" aria-labelledby="preferences-delete-title">
          <p className="eyebrow">{t("settings.ledgerEyebrow")}</p>
          <h2 id="preferences-delete-title">{t("settings.deleteBehaviorTitle")}</h2>
          <ChoiceGroup name="delete-action" legend={t("settings.deleteActionLegend")} options={DELETE_ACTION_OPTIONS} value={deleteAction} onChange={onDeleteActionChange} />
        </section>
        <section className="settings-preferences-block" aria-labelledby="preferences-negative-title">
          <p className="eyebrow">{t("settings.accountingEyebrow")}</p>
          <h2 id="preferences-negative-title">{t("settings.negativePolicyTitle")}</h2>
          <ChoiceGroup name="negative-balance" legend={t("settings.negativeLegend")} options={NEGATIVE_BALANCE_OPTIONS} value={negativeBalancePolicy} onChange={onNegativeBalancePolicyChange} />
        </section>
        <section className="settings-preferences-block" aria-labelledby="preferences-localization-title">
          <h2 id="preferences-localization-title">{t("settings.localeTitle")}</h2>
          <LanguageControl />
        </section>
        <section className="settings-preferences-block" aria-labelledby="preferences-ai-title">
          <p className="eyebrow">{t("settings.voiceEyebrow")}</p>
          <h2 id="preferences-ai-title">{t("settings.aiPreferenceTitle")}</h2>
          <ChoiceGroup
            name="entity-account"
            legend={t("settings.entityAccount")}
            showLegend
            options={ENTITY_POLICY_OPTIONS}
            value={entityPolicy.account}
            onChange={(value) => onEntityPolicyChange({ ...entityPolicy, account: value })}
          />
          <ChoiceGroup
            name="entity-category"
            legend={t("settings.entityCategory")}
            showLegend
            options={CATEGORY_POLICY_OPTIONS}
            value={entityPolicy.category}
            onChange={(value) => onEntityPolicyChange({ ...entityPolicy, category: value })}
          />
        </section>
        <a className="privacy-link" href="/privacy">{t("privacy.title")}</a>
      </div>
    </section>
  );

  const contents: Record<SettingsSection, () => ReactNode> = {
    account: () => <AccountPage {...accountProps} />,
    accounts: () => (
      <LedgerAccountsPanel
        accounts={accounts}
        records={records}
        drafts={drafts}
        onAddAccount={onAddAccount}
        onEditAccount={onEditAccount}
        onRemoveAccount={onRemoveAccount}
        onSaveInitialFunding={onSaveInitialFunding}
        onReopenOnboarding={onReopenOnboarding}
      />
    ),
    data: () => (
      <ImportExportPanel
        accounts={accounts}
        records={records}
        categories={[...new Set([...expenseCategories, ...incomeCategories, ...customCategories])]}
        onAddAccount={onAddAccount}
        onImport={onImport}
        onUndoImport={onUndoImport}
        onMoveStart={onMoveStart}
        onDraft={onDraft}
        onOpenLedger={onOpenLedger}
      />
    ),
    categories: () => <CategoriesPanel records={records} customCategories={customCategories} setCustomCategories={setCustomCategories} onRename={onRenameCategory} />,
    preferences: renderPreferences,
  };

  const tabs: Array<{ id: SettingsSection; label: string }> = [
    { id: "account", label: t("settings.accountTab") },
    { id: "accounts", label: t("settings.accountsTab") },
    { id: "data", label: t("settings.dataTab") },
    { id: "categories", label: t("settings.categoriesTab") },
    { id: "preferences", label: t("settings.preferencesTab") },
  ];

  return (
    <section className="settings-page">
      <div className="settings-tabs" role="tablist" aria-label={t("settings.sectionsAria")}>
        {tabs.map((tab) => (
          <button
            className={`settings-tab ${section === tab.id ? "active" : ""}`}
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={section === tab.id}
            onClick={() => setSection(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="settings-content" role="tabpanel">
        {contents[section]()}
      </div>
    </section>
  );
}

type ChoiceOption<Value extends string> = { value: Value; labelKey: string; hintKey?: string };

/**
 * One setting with its choices. What a choice does is written under it: a hover
 * title is out of reach on a phone, and 作廢 against 真正刪除 is not something
 * to find out by trying.
 */
function ChoiceGroup<Value extends string>({ name, legend, showLegend = false, options, value, onChange }: Readonly<{
  name: string;
  legend: string;
  // Only needed when one heading covers several groups.
  showLegend?: boolean;
  options: ReadonlyArray<ChoiceOption<Value>>;
  value: Value;
  onChange: (value: Value) => void;
}>) {
  const { t } = useI18n();
  const id = useId();
  return (
    <fieldset className={`choice-group ${options.some((option) => option.hintKey) ? "with-hints" : ""}`}>
      <legend className={showLegend ? undefined : "visually-hidden"}>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="choice-option">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            aria-labelledby={`${id}-${option.value}`}
            aria-describedby={option.hintKey ? `${id}-${option.value}-hint` : undefined}
            onChange={() => onChange(option.value)}
          />
          <span id={`${id}-${option.value}`}>{t(option.labelKey)}</span>
          {option.hintKey ? <small id={`${id}-${option.value}-hint`}>{t(option.hintKey)}</small> : null}
        </label>
      ))}
    </fieldset>
  );
}

const LOCALE_OPTIONS: Array<{ value: "zh-TW" | "en-US"; labelKey: string }> = [
  { value: "zh-TW", labelKey: "settings.localeZhTW" },
  { value: "en-US", labelKey: "settings.localeEnUS" },
];

// Language switcher for the 本地化 preferences block. Changing the locale
// persists it, updates <html lang>, and re-renders every subscribed component
// through the i18n context (see src/i18n).
function LanguageControl() {
  const { t, locale, setLocale } = useI18n();
  return <ChoiceGroup name="locale" legend={t("settings.localeTitle")} options={LOCALE_OPTIONS} value={locale === "en-US" ? "en-US" : "zh-TW"} onChange={setLocale} />;
}

function CategoriesPanel({ records: allRecords, customCategories, setCustomCategories, onRename }: Readonly<{
  records: LocalLedgerRecord[];
  customCategories: string[];
  setCustomCategories: Dispatch<SetStateAction<string[]>>;
  onRename: (previous: string, name: string) => void;
}>) {
  const { t } = useI18n();
  const records = allRecords.filter((record) => record.recordState !== "voided");
  const used = new Set(records.map((record) => record.category).filter((value): value is string => Boolean(value)));
    const counts = new Map<string, number>();
  for (const record of records) {
    if (!record.category) continue;
    counts.set(record.category, (counts.get(record.category) ?? 0) + 1);
  }
  // Used ones first, then the user's own, then the rest in their usual order.
  const all = [...new Set([...customCategories, ...expenseCategories, ...incomeCategories, ...used])]
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [error, setError] = useState("");

  const isCustom = (name: string) => customCategories.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase());
  const normalized = (name: string) => name.trim().replace(/\s+/g, " ");

  const addCategory = () => {
    const name = normalized(newName);
    if (!name) {
      setError(t("settings.categoryNameRequired"));
      return;
    }
    if (all.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError(t("settings.categoryExists"));
      return;
    }
    setCustomCategories((current) => [...current, name]);
    setNewName("");
    setAdding(false);
    setError("");
  };

  const renameCategory = (previous: string) => {
    const name = normalized(editName);
    if (!name) {
      setError(t("settings.categoryRenameRequired"));
      return;
    }
    if (name.toLocaleLowerCase() !== previous.toLocaleLowerCase() && all.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setError(t("settings.categoryExists"));
      return;
    }
    setCustomCategories((current) => current.map((item) => item.toLocaleLowerCase() === previous.toLocaleLowerCase() ? name : item));
    if (name !== previous) onRename(previous, name);
    setEditing(null);
    setError("");
  };

  const removeCategory = (name: string) => {
    setCustomCategories((current) => current.filter((item) => item.toLocaleLowerCase() !== name.toLocaleLowerCase()));
    setError("");
  };

  return (
    <section className="settings-preferences-block" aria-labelledby="categories-title">
      <h2 id="categories-title">{t("settings.categoriesTitle")}</h2>
      {adding ? (
        <div className="category-add-form">
          <label htmlFor="new-category-name">{t("settings.categoryNew")}</label>
          <input id="new-category-name" type="text" value={newName} onChange={(event) => setNewName(event.target.value)} placeholder={t("settings.categoryNewPlaceholder")} />
          <button className="secondary-action" type="button" onClick={addCategory}>{t("settings.categoryAddThis")}</button>
          <button className="quiet-action" type="button" onClick={() => { setAdding(false); setError(""); }}>{t("settings.categoryCancel")}</button>
        </div>
      ) : (
        <button className="secondary-action align-start" type="button" onClick={() => setAdding(true)}>{t("settings.categoryAdd")}</button>
      )}
      {error ? <p className="auth-message" role="alert">{error}</p> : null}
      {all.length > 0 ? (
        <ul className="category-list">
          {all.map((category) => {
            const count = counts.get(category);
            return (
              <li key={category}>
                {editing === category ? (
                  <span className="category-edit-row">
                    <input type="text" value={editName} onChange={(event) => setEditName(event.target.value)} aria-label={t("settings.categoryRenameAria", { name: category })} />
                    <button className="text-action" type="button" onClick={() => renameCategory(category)}>{t("settings.categorySave")}</button>
                    <button className="quiet-action" type="button" onClick={() => { setEditing(null); setError(""); }}>{t("settings.categoryCancel")}</button>
                  </span>
                ) : (
                  <>
                    <CategoryTile category={category} size={32} />
                    <span className="category-list-name">{category}</span>
                    {count ? <span className="category-list-count">{t("settings.categoryCount", { count })}</span> : null}
                    {isCustom(category) ? (
                      <span className="category-row-actions">
                        <button className="text-action" type="button" onClick={() => { setEditing(category); setEditName(category); setError(""); }}>{t("settings.categoryRename")}</button>
                        <button className="text-action danger-action" type="button" onClick={() => removeCategory(category)}>{t("settings.categoryDelete")}</button>
                      </span>
                    ) : (
                      <span className="category-list-builtin">{t("settings.categoryBuiltin")}</span>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="panel-copy">{t("settings.categoryEmpty")}</p>
      )}
    </section>
  );
}

const ENTITY_POLICY_OPTIONS: Array<{ value: AiEntityPolicyOption; labelKey: string; hintKey: string }> = [
  { value: "existing", labelKey: "settings.entityPolicyExisting", hintKey: "settings.entityPolicyExistingHint" },
  { value: "ask", labelKey: "settings.entityPolicyAsk", hintKey: "settings.entityPolicyAskHint" },
  { value: "auto", labelKey: "settings.entityPolicyAuto", hintKey: "settings.entityPolicyAutoHint" },
];

const CATEGORY_POLICY_OPTIONS: typeof ENTITY_POLICY_OPTIONS = [
  { value: "existing", labelKey: "settings.entityPolicyExisting", hintKey: "settings.entityPolicyCategoryExistingHint" },
  { value: "ask", labelKey: "settings.entityPolicyAsk", hintKey: "settings.entityPolicyAskHint" },
  { value: "auto", labelKey: "settings.entityPolicyAuto", hintKey: "settings.entityPolicyCategoryAutoHint" },
];

function PasswordInput({ id, value, autoComplete, visible, onValueChange, onToggleVisible }: Readonly<{
  id: string;
  value: string;
  autoComplete: string;
  visible: boolean;
  onValueChange: (value: string) => void;
  onToggleVisible: () => void;
}>) {
  const { t } = useI18n();
  return (
    <div className="password-field">
      <input
        id={id}
        type={visible ? "text" : "password"}
        required
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
      />
      <button
        type="button"
        className="password-toggle"
        aria-label={visible ? t("auth.hidePassword") : t("auth.showPassword")}
        onClick={onToggleVisible}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function AccountPage({ headingId, authState, authMessage, cloudDataOwnerMatches, handoffCounts, storageStatus, identities, onSignIn, onSignUp, onRequestPasswordReset, onRecoverPasswordFromLink, onUpdatePassword, onSignInWithOAuth, onLinkIdentity, onUnlinkIdentity, onClaimLocalWorkspace, cloudRestore, onFindStatements, onSignOut }: AccountPageProps) {
  const isSignedIn = authState === "signed-in";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryLink, setRecoveryLink] = useState("");
  // The paste-a-reset-link rescue (webviews) stays collapsed by default so it
  // does not compete with the primary forgot-password action; reveal on demand.
  const [showRecoveryLink, setShowRecoveryLink] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [newPasswordVisible, setNewPasswordVisible] = useState(false);
  const { t } = useI18n();
  const [authView, setAuthView] = useState<"sign-in" | "sign-up" | "forgot-password">("sign-in");
  const [signUpError, setSignUpError] = useState("");
  // A message that is there on arrival comes from the way back from Google.
  const [usedProvider, setUsedProvider] = useState(true);

  const switchAuthView = (view: "sign-in" | "sign-up" | "forgot-password") => {
    setAuthView(view);
    setSignUpError("");
    setConfirmPassword("");
    setPasswordVisible(false);
    setConfirmPasswordVisible(false);
    setShowRecoveryLink(false);
  };

  const previousAuthMessage = useRef(authMessage);
  useEffect(() => {
    const alreadyRegistered = alreadyRegisteredMessage();
    if (authView === "sign-up" && authMessage === alreadyRegistered && previousAuthMessage.current !== alreadyRegistered) {
      switchAuthView("sign-in");
    }
    previousAuthMessage.current = authMessage;
  }, [authMessage, authView]);

  const handleSignIn = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUsedProvider(false);
    onSignIn(email, password).catch(() => undefined);
  };

  const handleSignUp = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setSignUpError(t("auth.passwordMismatch"));
      return;
    }
    setUsedProvider(false);
    onSignUp(email, password).catch(() => undefined);
  };

  const handlePasswordReset = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onRequestPasswordReset(email).catch(() => undefined);
  };

  const handleRecoveryLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onRecoverPasswordFromLink(recoveryLink).catch(() => undefined);
  };

  const handlePasswordUpdate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onUpdatePassword(newPassword).catch(() => undefined);
  };

  const renderAuthModeSwitch = () => (
    <fieldset className="segmented-fieldset">
      <legend className="visually-hidden">{t("auth.signInOrSignUp")}</legend>
      <div className="segmented-control">
        {(["sign-in", "sign-up"] as const).map((view) => (
          <label className={authView === view ? "active" : ""} key={view}>
            <input checked={authView === view} name="auth-view" type="radio" value={view} onChange={() => switchAuthView(view)} />
            <span>{view === "sign-in" ? t("auth.signIn") : t("auth.signUp")}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  const signInWith = (provider: "google" | "facebook") => {
    setUsedProvider(true);
    onSignInWithOAuth(provider).catch(() => undefined);
  };

  // One tap comes before a form with a password, and what went wrong is said
  // next to the button that was pressed.
  const renderProviderActions = () => (
    <>
      <div className="auth-provider-actions">
        <button className="auth-provider-action" type="button" onClick={() => signInWith("google")}>
          <img className="auth-provider-mark" src={googleG} alt="" /> {t("auth.continueWithGoogle")}
        </button>
        <button className="auth-provider-action" type="button" onClick={() => signInWith("facebook")}>
          <img className="auth-provider-mark" src={facebookF} alt="" /> {t("auth.continueWithFacebook")}
        </button>
      </div>
      {authMessage && usedProvider ? <p className="auth-message" role="alert">{authMessage}</p> : null}
      <p className="auth-divider">{t("auth.orUse")}</p>
    </>
  );

  const accountSubmitLabel = (): string => {
    if (authView === "sign-up") {
      return authState === "loading" ? t("auth.creatingAccount") : t("auth.signUp");
    }
    return authState === "loading" ? t("auth.signingIn") : t("auth.continue");
  };

  const renderRecoveryForm = () => (
    <form className="auth-form account-page-form" onSubmit={handlePasswordUpdate}>
      <p className="field-help">{t("auth.recoveryIntro")}</p>
      <label htmlFor="account-new-password">{t("auth.newPassword")}</label>
      <PasswordInput id="account-new-password" value={newPassword} autoComplete="new-password" visible={newPasswordVisible} onValueChange={setNewPassword} onToggleVisible={() => setNewPasswordVisible((current) => !current)} />
      <button className="primary-action auth-submit" type="submit">
        <KeyRound size={18} aria-hidden="true" />
        {t("auth.setNewPassword")}
      </button>
      {authMessage ? <p className="auth-message" role="alert">{authMessage}</p> : null}
    </form>
  );

  const renderForgotPasswordForm = () => (
    <>
      <form className="auth-form account-page-form" onSubmit={handlePasswordReset}>
        <p className="field-help">{t("auth.forgotIntro")}</p>
        <label htmlFor="account-reset-email">{t("auth.email")}</label>
        <input id="account-reset-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <button className="primary-action auth-submit" type="submit" disabled={authState === "loading"}>
          <KeyRound size={18} aria-hidden="true" />
          {authState === "loading" ? t("auth.sendingLink") : t("auth.sendResetLink")}
        </button>
        <button className="quiet-action" type="button" onClick={() => switchAuthView("sign-in")}>{t("auth.backToSignIn")}</button>
      </form>
      {showRecoveryLink ? (
        <form className="auth-form account-page-form" onSubmit={handleRecoveryLink}>
          <p className="field-help">{t("auth.recoveryLinkIntro")}</p>
          <label htmlFor="account-reset-link">{t("auth.resetLink")}</label>
          <input id="account-reset-link" type="url" inputMode="url" autoComplete="url" required value={recoveryLink} onChange={(event) => setRecoveryLink(event.target.value)} placeholder="https://.../account#access_token=..." />
          <button className="primary-action auth-submit" type="submit" disabled={authState === "loading"}>
            <KeyRound size={18} aria-hidden="true" />
            {authState === "loading" ? t("auth.checkingLink") : t("auth.useResetLink")}
          </button>
        </form>
      ) : (
        <button className="quiet-action auth-forgot-action" type="button" onClick={() => setShowRecoveryLink(true)}>
          {t("auth.pasteRecoveryLink")}
        </button>
      )}
      {authMessage ? <p className="auth-message" role="alert">{authMessage}</p> : null}
    </>
  );

  const renderAuthForm = () => (
    <form className="auth-form account-page-form" onSubmit={authView === "sign-up" ? handleSignUp : handleSignIn}>
      <p className="field-help">{t("auth.whySignIn")}</p>
      {renderProviderActions()}
      {renderAuthModeSwitch()}
      <label htmlFor="account-email">{t("auth.email")}</label>
      <input id="account-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      <div className="auth-password-row">
        <label htmlFor="account-password">{t("auth.password")}</label>
      </div>
      <PasswordInput id="account-password" value={password} autoComplete={authView === "sign-up" ? "new-password" : "current-password"} visible={passwordVisible} onValueChange={setPassword} onToggleVisible={() => setPasswordVisible((current) => !current)} />
      {authView === "sign-in" ? <button className="quiet-action auth-forgot-action" type="button" onClick={() => switchAuthView("forgot-password")}>{t("auth.forgotPassword")}</button> : null}
      {authView === "sign-up" ? (
        <>
          <label htmlFor="account-confirm-password">{t("auth.confirmPassword")}</label>
          <PasswordInput id="account-confirm-password" value={confirmPassword} autoComplete="new-password" visible={confirmPasswordVisible} onValueChange={setConfirmPassword} onToggleVisible={() => setConfirmPasswordVisible((current) => !current)} />
          {signUpError ? <p className="auth-message" role="alert">{signUpError}</p> : null}
        </>
      ) : null}
      <button className="primary-action auth-submit" type="submit" disabled={authState === "loading"}>
        {authView === "sign-up" ? <UserPlus size={18} aria-hidden="true" /> : <LogIn size={18} aria-hidden="true" />}
        {accountSubmitLabel()}
      </button>
      {authMessage && !usedProvider ? <p className="auth-message" role="alert">{authMessage}</p> : null}
    </form>
  );

  const renderHandoffForm = () => (
    <div className="auth-form account-page-form">
      <p className="field-help">{t("auth.handoffIntro")}</p>
      <dl className="handoff-list" aria-label={t("auth.handoffSummaryAria")}>
        <div><dt>{t("auth.handoffAccounts")}</dt><dd>{handoffCounts.accounts}</dd></div>
        <div><dt>{t("auth.handoffRecords")}</dt><dd>{handoffCounts.records}</dd></div>
        <div><dt>{t("auth.handoffDrafts")}</dt><dd>{handoffCounts.drafts}</dd></div>
        <div><dt>{t("auth.handoffMeals")}</dt><dd>{handoffCounts.meals}</dd></div>
        <div><dt>{t("auth.handoffMedia")}</dt><dd>{handoffCounts.media}</dd></div>
      </dl>
      <button className="primary-action" type="button" onClick={onClaimLocalWorkspace}>
        <Cloud size={18} aria-hidden="true" />
        {t("auth.confirmCloudHandoff")}
      </button>
      <button className="secondary-action" type="button" onClick={() => onSignOut().catch(() => undefined)}>
        <LogOut size={18} aria-hidden="true" />
        {t("auth.signOut")}
      </button>
    </div>
  );

  const renderSignedInAccount = () => {
    const hasEmailIdentity = identities.some((identity) => identity.provider === "email");
    return (
      <div className="auth-form account-page-form">
        <output className={`account-storage-status ${storageStatus.tone}`} aria-live="polite">
          <strong>{storageStatus.label}</strong>
          <span>{storageStatus.detail}</span>
        </output>
        <RestoreFromCloud {...cloudRestore} />
        <MailOffer email={googleAddress(identities)} onLook={onFindStatements} />
        <fieldset className="linked-identities">
          <legend>{t("auth.signInMethods")}</legend>
          <ul>
            {hasEmailIdentity ? (
              <li className="identity-row">
                <span className="identity-name">{t("auth.emailPassword")}</span>
                <span className="identity-badge">{t("auth.primary")}</span>
              </li>
            ) : null}
            {(["google", "facebook"] as const).map((provider) => {
              const identity = identities.find((entry) => entry.provider === provider);
              return (
                <li className="identity-row" key={provider}>
                  <span className="identity-name">
                    <img className="auth-provider-mark" src={provider === "google" ? googleG : facebookF} alt="" />
                    {provider === "google" ? "Google" : "Facebook"}
                  </span>
                  {identity ? (
                    <button className="quiet-action" type="button" onClick={() => onUnlinkIdentity(identity).catch(() => undefined)}>{t("auth.unlink")}</button>
                  ) : (
                    <button className="quiet-action" type="button" onClick={() => onLinkIdentity(provider).catch(() => undefined)}>{provider === "google" ? t("auth.linkGoogle") : t("auth.linkFacebook")}</button>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
        <button className="secondary-action" type="button" onClick={() => onSignOut().catch(() => undefined)}>
          <LogOut size={18} aria-hidden="true" />
          {t("auth.signOut")}
        </button>
        {authMessage ? <p className="auth-message" role="alert">{authMessage}</p> : null}
      </div>
    );
  };

  const renderAccountContent = () => {
    if (authState === "password-recovery") {
      return renderRecoveryForm();
    }
    if (!isSignedIn) {
      if (isLocalDevelopmentMode) {
        return <p className="field-help">{t("auth.localPreviewNoAuth")}</p>;
      }
      if (authView === "forgot-password") {
        return renderForgotPasswordForm();
      }
      return renderAuthForm();
    }
    if (!cloudDataOwnerMatches) {
      return renderHandoffForm();
    }
    return renderSignedInAccount();
  };

  return (
    <div className="account-page">
      <Panel id={headingId} title={t("auth.optionalCloudSync")}>
        {renderAccountContent()}
      </Panel>
    </div>
  );
}

function NotFoundPage({ navigate }: Readonly<{ navigate: (item: NavItem) => void }>) {
  const { t } = useI18n();
  return (
    <Panel title={t("notFound.title")} eyebrow={t("notFound.eyebrow")}>
      <p className="panel-copy">{t("notFound.copy")}</p>
      <button className="secondary-action align-start" type="button" onClick={() => navigate(navItemFor("overview"))}>
        <Home size={18} aria-hidden="true" />
        {t("notFound.goOverview")}
      </button>
    </Panel>
  );
}

function Panel({ title, eyebrow, id, children }: Readonly<{ title: string; eyebrow?: string; id?: string; children: React.ReactNode }>) {
  return (
    <article className="panel">
      <div className="panel-heading">
        <div>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2 id={id}>{title}</h2>
        </div>
      </div>
      {children}
    </article>
  );
}

function routeTitle(route: AppRoute) {
  switch (route) {
    case "overview":
      return t("route.overview");
    case "ledger":
      return t("route.ledger");
    case "capture":
      return t("route.capture");
    case "zone":
      return t("route.zone");
    case "settings":
      return t("route.settings");
    default:
      return t("route.notFound");
  }
}

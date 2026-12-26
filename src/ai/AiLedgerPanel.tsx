import { askedRecords, findMeant, findMeantRecord, lastRecordOf, readCommand, type Command, type Fix } from "./command";
import { formatAccountBalance } from "../manualLedger/balances";
import { flowTotals } from "../manualLedger/ledgerGroups";
import { budgetFrom, readBudget, writeBudget } from "../overview/budget";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Mic, Square, X } from "lucide-react";
import { t } from "../i18n";
import { useI18n } from "../i18n/react";
import { friendlyDate, localToday } from "../appShell/dates";
import type { TransactionDraft } from "../appShell/drafts";
import { accountsToOffer, type LocalAccount } from "../manualLedger/accounts";
import { recordTitle } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { BudgetNote } from "../overview/BudgetNote";
import { formatAmountString, minorUnitsToMajorNumber, parseMinorUnits } from "../manualLedger/money";
import { alreadyRecorded, pastedTwice } from "./alreadyRecorded";
import { withCaptureDefaults, type UsualEntry } from "./captureDefaults";
import { CategoryTile } from "../taxonomy/CategoryTile";
import { isAiConfigured } from "./config";
import { aiIsResting, noteAiResult } from "./availability";
import { isOneTimeCode, readBankText } from "./bankText";
import { requestAiJson } from "./client";
import { EntryCard, hasInferredField, kindOf } from "./EntryCard";
import { DEFAULT_AI_ENTITY_POLICY, type AiEntityPolicy } from "./entityPolicy";
import { FALLBACK_INCOME_CATEGORY, paidBySomeoneElse, parseLedgerSentence, withSpokenRepeats, type LocalParseHistoryEntry } from "./localParse";
import { expensePaidBack } from "./paidBack";
import { ModeBPanel } from "./ModeBPanel";
import { buildLedgerSystemPrompt, buildUserPrompt } from "./prompt";
import { parseDraftSuggestion, parseDraftSuggestions, type AiDraftSuggestion, type AiSuggestionInput, type NewEntityCarrier } from "./parse";
import { readPendingCapture, writePendingCapture } from "./pendingCapture";
import { useSentenceSpeech, type SentenceSpeech } from "./useSentenceSpeech";

// The on-device parser can answer a sentence at once, so a slow provider does
// not get the full request timeout before the user sees anything.
const TEXT_TIMEOUT_MS = 10_000;
// With more entries than this the save button would be off a phone's screen, so it floats above the list.
const SHORT_LIST = 4;

export type AiLedgerPanelProps = Readonly<{
  accounts: Array<{ name: string; currency: string; closedAt?: string }>;
  categories: string[];
  // Per-entity-type policy for whether capture may mention accounts or
  // categories that do not exist yet (see ADR 0012). Defaults to existing-only
  // so current behavior is preserved.
  entityPolicy?: AiEntityPolicy;
  // The account an entry gets when none was said. Without it an entry that
  // names no account is rejected.
  defaultAccount?: string;
  // Past entries, newest first, so a repeated item keeps its category.
  history?: readonly LocalParseHistoryEntry[];
  // The ledger, so an entry that seems to be in it already is pointed out.
  records?: readonly LocalLedgerRecord[];
  // What the user keeps buying, offered as one-tap entries.
  usual?: readonly UsualEntry[];
  // Creates the not-yet-existing accounts/categories a suggestion carries
  // (account with TWD like the default wallet, category appended to custom
  // categories). Called only for ask/auto policies, right before the confirmed
  // write. Returns the created accounts (empty when none were needed), or
  // false when creation fails.
  onResolveNewEntities?: (suggestion: NewEntityCarrier) => LocalAccount[] | false;
  // Writes the official record. extraAccounts carries the accounts that were
  // just created for this write, so validation and balance tracking see them
  // even though the caller's accounts state has not re-rendered yet.
  onSaveRecord: (draft: TransactionDraft, extraAccounts?: LocalAccount[]) => string | null;
  onSaveDraft: (draft: TransactionDraft) => void;
  // Takes back records that were just written, by their draft ids. Without it
  // the saved message offers no undo.
  onUndoSave?: (draftIds: string[]) => void;
  // Changes one thing about a record in the ledger, or takes the record out of
  // it, once the user pressed the button that says so. Returns why it cannot.
  onFixRecord?: (id: string, to: Fix) => string | null;
  onRemoveRecord?: (id: string) => void;
  // What an account holds, or still owes, as the overview writes it.
  balanceOf?: (account: string) => string;
  // Prefills the ledger form with the fields the AI could identify so the
  // user can complete the remaining ones (account, category, …) manually.
  // Optional: the 新增 voice page has no manual form, so the button hides.
  onApplyToForm?: (suggestion: AiDraftSuggestion) => void;
  // Opens the ledger from the saved message. Optional like onApplyToForm.
  onOpenLedger?: () => void;
  // Controlled mode for the 新增 header switch: when onModeChange is provided
  // the panel uses the given mode and does not render its own switch.
  mode?: "a" | "b";
  onModeChange?: (mode: "a" | "b") => void;
}>;

// The 整段口說 / 逐欄口說 pill switch. Rendered in the page header on 新增
// and inside the panel on the Zone page.
export function AiModeSwitch({ mode, onModeChange }: Readonly<{ mode: "a" | "b"; onModeChange: (mode: "a" | "b") => void }>) {
  const { t } = useI18n();
  return (
    <div className="ai-mode-switch" role="tablist" aria-label={t("ai.modeAria")}>
      <button className={`ai-mode-tab ${mode === "a" ? "active" : ""}`} type="button" role="tab" aria-selected={mode === "a"} onClick={() => onModeChange("a")}>{t("ai.modeA")}</button>
      <button className={`ai-mode-tab ${mode === "b" ? "active" : ""}`} type="button" role="tab" aria-selected={mode === "b"} onClick={() => onModeChange("b")}>{t("ai.modeB")}</button>
    </div>
  );
}

export function AiLedgerPanel(props: AiLedgerPanelProps) {
  const { accounts, categories, entityPolicy = DEFAULT_AI_ENTITY_POLICY, onResolveNewEntities, onSaveRecord, onSaveDraft, mode: controlledMode, onModeChange } = props;
  const [internalMode, setInternalMode] = useState<"a" | "b">("a");
  const mode = controlledMode ?? internalMode;
  const setMode = onModeChange ?? setInternalMode;

  return (
    <div className="ai-ledger-panel">
      {!onModeChange ? <AiModeSwitch mode={mode} onModeChange={setMode} /> : null}
      {mode === "b" ? (
        <ModeBPanel
          accounts={accounts}
          categories={categories}
          defaultAccount={props.defaultAccount}
          entityPolicy={entityPolicy}
          onResolveNewEntities={onResolveNewEntities}
          onSaveRecord={onSaveRecord}
          onSaveDraft={onSaveDraft}
          onUndoSave={props.onUndoSave}
          onOpenLedger={props.onOpenLedger}
          records={props.records}
        />
      ) : <SentenceCapture {...props} entityPolicy={entityPolicy} />}
    </div>
  );
}

type Notice = { tone: "error" | "info" | "saved"; text: string; undo?: readonly AiDraftSuggestion[]; action?: { label: string; run: () => void }; withBudget?: boolean };

// Mode A: say or type a whole sentence, check the entries, save them together.
function SentenceCapture({ accounts, categories, entityPolicy, defaultAccount, history, records = [], usual = [], onResolveNewEntities, onSaveRecord, onSaveDraft, onUndoSave, onFixRecord, onRemoveRecord, balanceOf, onApplyToForm, onOpenLedger }: AiLedgerPanelProps & Readonly<{ entityPolicy: AiEntityPolicy }>) {
  const { t } = useI18n();
  const suggestionFrom = (input: AiSuggestionInput, id?: string) =>
    parseDraftSuggestion(input, accounts, categories, localToday(), entityPolicy, id);

  /** Money back for an expense in the ledger is tied to it, so that it is not counted as income. */
  const tied = (suggestion: AiDraftSuggestion): AiDraftSuggestion => {
    const { input } = suggestion;
    if (input.refunds !== undefined && (!input.refunds || records.some(({ id }) => id === input.refunds))) return suggestion;
    const found = expensePaidBack(suggestion, records);
    if (!found?.sure) return input.refunds === undefined ? suggestion : suggestionFrom({ ...input, refunds: "" }, suggestion.id);
    return suggestionFrom({ ...input, refunds: found.expense.id, category: found.expense.category }, suggestion.id);
  };

  const [pending] = useState(readPendingCapture);
  const [inputText, setInputText] = useState(pending.text);
  const [image, setImage] = useState<SelectedImage | null>(null);
  const [suggestions, setSuggestions] = useState<AiDraftSuggestion[]>(() => pending.entries.map((input) => tied(suggestionFrom(input))));
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // A one-time code pasted by mistake is not kept on the device.
  useEffect(() => writePendingCapture(isOneTimeCode(inputText) ? "" : inputText, suggestions), [inputText, suggestions]);

  const receive = (parsed: AiDraftSuggestion[]) => {
    // New sentences add to what is still waiting, so "還有咖啡 80" said after a
    // first sentence does not throw the first one away.
    setSuggestions((current) => [...current, ...parsed.map(tied)]);
    setOpenId(null);
    setInputText("");
    setImage(null);
  };
  const addUsual = (entry: UsualEntry) => {
    setSuggestions((current) => [...current, suggestionFrom({ ...entry.input, date: localToday() })]);
    setOpenId(null);
    setNotice(null);
  };
  const { loading, submit } = useSentenceParse({ accounts, categories, entityPolicy, defaultAccount, history, receive, obey: (command) => obey(command), setNotice, forgetText: () => setInputText("") });

  const speech = useSentenceSpeech({
    onSentence: (sentence) => {
      const whole = [inputText.trim(), sentence].filter(Boolean).join(" ");
      setInputText(whole);
      void submit(whole, image?.dataUrl);
    },
    onError: (message) => setNotice({ tone: "error", text: message }),
  });

  const change = (id: string, patch: Partial<AiSuggestionInput>) => {
    setSuggestions((current) => current.map((suggestion) => {
      if (suggestion.id !== id) return suggestion;
      const { input } = suggestion;
      const next: AiSuggestionInput = { ...input, ...patch };
      // What the user corrected by hand is stated, not guessed.
      if (Array.isArray(input.explicit)) next.explicit = [...input.explicit, ...Object.keys(patch)];
      return suggestionFrom(next, id);
    }));
  };
  const edit = (id: string, patch: Partial<AiSuggestionInput>) => {
    change(id, patch);
    // A rejected card is open by itself; keep it open once it becomes valid, so
    // the controls do not vanish under the user's finger.
    setOpenId(id);
  };
  const remove = (id: string) => setSuggestions((current) => current.filter((suggestion) => suggestion.id !== id));

  const changeRecord = (record: LocalLedgerRecord, command: Extract<Command, { kind: "fix" | "remove" }>) => {
    const name = recordTitle(record);
    const about = { name, day: friendlyDate(record.localDate, localToday()), amount: formatAmountString(record.amount, record.currency) };
    if (command.kind === "fix") {
      const { to } = command;
      const next = fixText(to, record.currency);
      const run = () => {
        const problem = onFixRecord?.(record.id, to) ?? null;
        setNotice(problem ? { tone: "error", text: problem } : { tone: "info", text: t("command.fixed", { name, amount: next }), withBudget: true });
      };
      setNotice({ tone: "info", text: t("command.fixAsk", { ...about, next }), ...(onFixRecord ? { action: { label: t("command.fixDo", { next }), run } } : {}) });
      return;
    }
    const run = () => {
      onRemoveRecord?.(record.id);
      setNotice({ tone: "info", text: t("command.removed", { name }), withBudget: true });
    };
    setNotice({ tone: "info", text: t("command.removeAsk", about), ...(onRemoveRecord ? { action: { label: t("command.removeDo"), run } } : {}) });
  };

  /** What is still waiting on this page changes at once; the ledger only after the button is pressed. */
  const obey = (command: Command) => {
    if (command.kind === "budget") {
      setNotice({ tone: "info", text: readBudget() ? "" : t("command.noBudget"), withBudget: true });
      return;
    }
    if (command.kind === "set-budget") {
      const budget = budgetFrom(command.amount, readBudget()?.currency ?? "TWD");
      if (!budget) return;
      const next = formatAmountString(budget.amount, budget.currency);
      const run = () => setNotice(writeBudget(budget) ? { tone: "info", text: t("command.budgetSet", { next }), withBudget: true } : { tone: "error", text: t("budget.notKept") });
      setNotice({ tone: "info", text: t("command.budgetAsk", { next }), action: { label: t("command.budgetDo", { next }), run } });
      return;
    }
    if (command.kind === "balance") {
      setNotice({ tone: "info", text: t("command.balance", { name: command.account, amount: balanceOf?.(command.account) ?? t("balance.unknown") }) });
      return;
    }
    if (command.kind === "last") {
      const { topic } = command;
      const record = lastRecordOf(records, topic, localToday());
      setNotice({ tone: "info", text: record ? t("command.last", { topic, day: friendlyDate(record.localDate, localToday()), amount: formatAmountString(record.amount, record.currency) }) : t("command.never", { topic }) });
      return;
    }
    if (command.kind === "nothing") {
      setNotice({ tone: "info", text: t("command.nothingSpent"), withBudget: true });
      return;
    }
    if (command.kind === "owed") {
      const { name, amount, toMe } = command;
      setNotice({ tone: "info", text: t(toMe ? "command.owedToMe" : "command.iOwe", { name, amount }) });
      return;
    }
    if (command.kind === "save") {
      if (ready.length > 0) saving.start(ready.map(({ id }) => id));
      else setNotice({ tone: "error", text: t(suggestions.length > 0 ? "command.notReady" : "command.nothingToSave") });
      return;
    }
    if (command.kind === "ask") {
      const { period, topic } = command;
      const found = askedRecords(records, command, localToday());
      const totals = flowTotals(found);
      const total = (command.income ? totals.income : totals.spent).map(({ currency, amount }) => formatAccountBalance(amount, currency)).join(" · ");
      const said = { period, topic: topic ? `「${topic}」` : "", total, count: found.length };
      const none = command.income ? "command.noIncome" : "command.noSpending";
      setNotice({ tone: "info", text: t(total ? (command.income ? "command.income" : "command.spent") : none, said), withBudget: !topic && !command.income });
      return;
    }
    const meant = suggestions[findMeant(suggestions.map(({ input }) => input), command.name, localToday())];
    const record = meant ? null : findMeantRecord(records, command.name, localToday());
    if (record) changeRecord(record, command);
    else if (!meant) setNotice({ tone: "error", text: command.name ? t("command.notFound", { name: command.name }) : t("command.nothing") });
    else if (command.kind === "fix") change(meant.id, "amount" in command.to ? { ...command.to, transferAmount: "" } : command.to);
    else remove(meant.id);
  };

  const saving = useSaveQueue({ suggestions, entityPolicy, onResolveNewEntities, onSaveRecord, remove, setNotice });
  const ready = suggestions.filter((suggestion) => suggestion.ok && suggestion.draft);

  const warningFor = (suggestion: AiDraftSuggestion): string | undefined => {
    const record = alreadyRecorded(suggestion, records);
    if (record) {
      const name = (record.itemNameMissing ? "" : record.itemName) || (record.counterpartyMissing ? "" : record.counterparty) || formatAmountString(record.amount, record.currency);
      return t("ai.alreadyRecorded", { name, day: friendlyDate(record.localDate, localToday()) });
    }
    return pastedTwice(suggestion, suggestions) ? t("ai.pastedTwice") : undefined;
  };

  const paidBackFor = (suggestion: AiDraftSuggestion) => {
    const { input } = suggestion;
    const expense = records.find(({ id }) => id === input.refunds) ?? expensePaidBack(suggestion, records)?.expense;
    if (!expense || input.kind !== "income") return undefined;
    return {
      label: t("ai.paidBackFor", { name: recordTitle(expense), day: friendlyDate(expense.localDate, localToday()), amount: formatAmountString(expense.amount, expense.currency) }),
      on: input.refunds === expense.id,
      onChange: (on: boolean) => change(suggestion.id, on
        ? { refunds: expense.id, category: expense.category }
        : { refunds: "", category: categories.includes(FALLBACK_INCOME_CATEGORY) ? FALLBACK_INCOME_CATEGORY : "" }),
    };
  };

  const saveAsDrafts = () => {
    for (const suggestion of ready) if (suggestion.draft) onSaveDraft(suggestion.draft);
    setSuggestions((current) => current.filter((suggestion) => !ready.includes(suggestion)));
    setNotice({ tone: "saved", text: t("ai.savedToQueue") });
  };

  // The entries come back as they were, ready to be corrected. They get new
  // ids, because the ones they were saved under belong to the undone records.
  const undoSave = (entries: readonly AiDraftSuggestion[]) => {
    onUndoSave?.(entries.flatMap(({ draft }) => draft ? [draft.id] : []));
    setSuggestions((current) => [...entries.map((entry) => suggestionFrom(entry.input)), ...current]);
    setNotice({ tone: "info", text: t("ai.undone") });
  };

  return (
    <>
      {suggestions.length > 0 ? (
        <section className={suggestions.length > SHORT_LIST ? "ai-suggestions long" : "ai-suggestions"} aria-label={t("ai.suggestionsAria")}>
          <header className="entry-list-heading">
            <h2>{t("ai.confirmHeading")}</h2>
            {ready.length > 1 ? <strong>{batchTotal(ready)}</strong> : null}
          </header>
          {suggestions.map((suggestion) => (
            <EntryCard
              key={suggestion.id}
              suggestion={suggestion}
              today={localToday()}
              warning={warningFor(suggestion)}
              paidBack={paidBackFor(suggestion)}
              open={openId === suggestion.id}
              accounts={accounts}
              categories={categories}
              onToggle={() => setOpenId((current) => current === suggestion.id ? null : suggestion.id)}
              onEdit={(patch) => edit(suggestion.id, patch)}
              onRemove={() => remove(suggestion.id)}
              onApplyToForm={onApplyToForm ? () => onApplyToForm(suggestion) : undefined}
            />
          ))}
          {suggestions.some(hasInferredField) ? <p className="field-help">{t("ai.inferredHint")}</p> : null}
          <div className="entry-list-actions">
            <button className="primary-action" type="button" disabled={ready.length === 0} onClick={() => saving.start(ready.map((suggestion) => suggestion.id))}>
              {ready.length > 1 ? t("ai.saveMany", { count: ready.length }) : t("ai.saveOne")}
            </button>
            <button className="quiet-action" type="button" disabled={ready.length === 0} onClick={saveAsDrafts}>{t("ai.saveDraft")}</button>
          </div>
        </section>
      ) : null}

      {notice ? <CaptureNotice notice={notice} records={records} onOpenLedger={onOpenLedger} onUndo={onUndoSave ? undoSave : undefined} /> : null}

      {saving.asking ? (
        <AskNewEntitiesDialog suggestion={saving.asking} onApprove={saving.approve} onCancel={saving.cancel} />
      ) : null}

      <CaptureComposer
        compact={suggestions.length > 0}
        example={t(EXAMPLES[records.length % EXAMPLES.length])}
        speech={speech}
        loading={loading}
        text={inputText}
        onTextChange={setInputText}
        image={image}
        onImageChange={(next) => { setImage(next); setNotice(null); }}
        onSubmit={() => void submit(inputText, image?.dataUrl)}
      />

      {usual.length > 0 ? (
        <section className="usual-entries" aria-label={t("ai.usual")}>
          <h2>{t("ai.usual")}</h2>
          <div>
            {usual.map((entry) => (
              <button key={entry.name} type="button" onClick={() => addUsual(entry)}>
                <CategoryTile category={entry.category} size={28} />
                <span>{entry.name}</span>
                <strong>{formatAmountString(entry.amount, entry.currency)}</strong>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

function fixText(to: Fix, currency: string): string {
  if ("amount" in to) return formatAmountString(to.amount, currency);
  if ("date" in to) return friendlyDate(to.date, localToday());
  return Object.values(to).join("");
}

function CaptureNotice({ notice, records, onOpenLedger, onUndo }: Readonly<{
  notice: Notice;
  records: readonly LocalLedgerRecord[];
  onOpenLedger?: () => void;
  onUndo?: (entries: readonly AiDraftSuggestion[]) => void;
}>) {
  const { t } = useI18n();
  if (notice.tone === "error") return <p className="capture-notice error" role="alert">{notice.text}</p>;
  const { undo } = notice;
  return (
    <output className={`capture-notice ${notice.tone}`}>
      <span>{notice.text}{undo || notice.withBudget ? <BudgetNote records={records} /> : null}</span>
      {notice.action ? <button type="button" onClick={notice.action.run}>{notice.action.label}</button> : null}
      {undo && onUndo ? <button type="button" onClick={() => onUndo(undo)}>{t("ai.undo")}</button> : null}
      {notice.tone === "saved" && onOpenLedger ? <button type="button" onClick={onOpenLedger}>{t("ai.openLedger")}</button> : null}
    </output>
  );
}

// The sum of the entries that are about to be saved: money in counts up, money
// out counts down, and currencies are never added together.
function batchTotal(suggestions: AiDraftSuggestion[]): string {
  const totals = new Map<string, bigint>();
  for (const suggestion of suggestions) {
    const { draft } = suggestion;
    if (!draft || draft.kind === "transfer") continue;
    const units = parseMinorUnits(draft.amount, draft.currency) ?? 0n;
    totals.set(draft.currency, (totals.get(draft.currency) ?? 0n) + (kindOf(suggestion) === "income" ? units : -units));
  }
  const allOut = [...totals.values()].every((units) => units <= 0n);
  return [...totals]
    .map(([currency, units]) => formatAmountString(String(minorUnitsToMajorNumber(allOut ? -units : units, currency)), currency))
    .join(" · ");
}

/**
 * Turns a sentence (and an optional photo) into entries. The cloud model reads
 * it when it can; when it is not set up, not reachable, or too slow, the
 * on-device parser does, and the user is told so. A photo needs the model.
 */
function useSentenceParse({ accounts, categories, entityPolicy, defaultAccount, history, receive, obey, setNotice, forgetText }: Readonly<{
  accounts: AiLedgerPanelProps["accounts"];
  categories: string[];
  entityPolicy: AiEntityPolicy;
  defaultAccount?: string;
  history?: readonly LocalParseHistoryEntry[];
  receive: (parsed: AiDraftSuggestion[]) => void;
  obey: (command: Command) => void;
  setNotice: (notice: Notice | null) => void;
  forgetText: () => void;
}>) {
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);

  const toSuggestions = (inputs: AiSuggestionInput[], today: string) => parseDraftSuggestions(
    inputs.map((input) => withCaptureDefaults(input, { account: defaultAccount, accounts: accountsToOffer(accounts), categories })),
    accounts, categories, today, entityPolicy,
  );

  const submit = async (rawText: string, imageDataUrl: string | undefined) => {
    const text = rawText.trim();
    if (inFlight.current) return;
    setNotice(null);
    if (!text && !imageDataUrl) {
      setNotice({ tone: "error", text: t("ai.enterOrSayError") });
      return;
    }
    // Compute once per submit so the prompt and the parsed drafts always agree
    // on the reference date, even across midnight.
    const today = localToday();
    const context = { accounts, categories, today, hour: new Date().getHours(), history };

    // A text message from the bank is read here and never sent to the model:
    // it can hold a one-time code, card digits, and a balance.
    const message = readBankText(text, context);
    if (message.kind !== "sentence") {
      if (message.kind === "purchase") {
        receive(toSuggestions(message.inputs, today));
        setNotice({ tone: "info", text: message.foreign ? t("ai.messageForeign", { price: message.foreign }) : t("ai.messageRead") });
        return;
      }
      if (message.kind === "code") forgetText();
      setNotice({ tone: "error", text: message.kind === "code" ? t("ai.messageCode") : t("ai.messageNoPurchase") });
      return;
    }

    const command = imageDataUrl ? null : readCommand(text, today, { accounts, categories });
    if (command) {
      forgetText();
      obey(command);
      return;
    }

    const readOnDevice = () => text ? parseLedgerSentence(text, context) : [];
    const parseOnDevice = () => toSuggestions(readOnDevice(), today);
    const payer = imageDataUrl ? "" : paidBySomeoneElse(text);
    if (payer && readOnDevice().length === 0) {
      setNotice({ tone: "info", text: t("ai.paidBySomeoneElse", { name: payer }) });
      return;
    }

    if (!isAiConfigured()) {
      const parsed = parseOnDevice();
      if (parsed.length > 0) receive(parsed);
      if (imageDataUrl) setNotice({ tone: "error", text: t("ai.photoNeedsAi") });
      else if (parsed.length === 0) setNotice({ tone: "error", text: t("ai.noTransactionsError") });
      return;
    }

    // The model failed a moment ago and the notice said so; a photo still
    // tries it, and so does a sentence the on-device rules make nothing of.
    const quick = !imageDataUrl && aiIsResting() ? parseOnDevice() : [];
    if (quick.length > 0) {
      receive(quick);
      return;
    }

    inFlight.current = true;
    setLoading(true);
    try {
      const result = await requestAiJson({
        system: buildLedgerSystemPrompt({ accounts, categories, today, entityPolicy }),
        user: buildUserPrompt(text, imageDataUrl),
        imageDataUrl,
        ...(imageDataUrl ? {} : { timeoutMs: TEXT_TIMEOUT_MS }),
      });
      noteAiResult(result.ok);
      const answered = result.ok ? toSuggestions(withSpokenRepeats(suggestionInputs(result.data), readOnDevice()), today) : [];
      if (answered.length > 0) {
        receive(answered);
        return;
      }
      const parsed = imageDataUrl ? [] : parseOnDevice();
      if (parsed.length > 0) {
        receive(parsed);
        setNotice({ tone: "info", text: t(!result.ok && result.signedOut ? "ai.parsedSignedOut" : "ai.parsedOnDevice") });
        return;
      }
      setNotice({ tone: "error", text: result.ok ? t("ai.noTransactionsError") : result.message });
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  return { loading, submit };
}

function suggestionInputs(payload: unknown): AiSuggestionInput[] {
  const items = Array.isArray(payload) ? payload : (payload as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items.map((item) => (item && typeof item === "object" ? item : {}) as AiSuggestionInput) : [];
}

// Whether saving this entry must first ask the user to create the
// not-yet-existing entities, per the per-entity-type ask policy.
function needsNewEntityAsk(suggestion: AiDraftSuggestion, policy: AiEntityPolicy): boolean {
  return Boolean(
    (suggestion.newAccount && policy.account === "ask")
    || (suggestion.newTransferAccount && policy.account === "ask")
    || (suggestion.newCategory && policy.category === "ask"),
  );
}

/**
 * Writes the entries one per render. Each write can create an account or move a
 * balance, and the next one has to see that; writing them all in one pass would
 * check every entry against the state from before the first. Creation stays part
 * of the confirmed write (ADR 0012), and the queue stops at the first problem
 * with the rest still on screen.
 */
function useSaveQueue({ suggestions, entityPolicy, onResolveNewEntities, onSaveRecord, remove, setNotice }: Readonly<{
  suggestions: AiDraftSuggestion[];
  entityPolicy: AiEntityPolicy;
  onResolveNewEntities: AiLedgerPanelProps["onResolveNewEntities"];
  onSaveRecord: AiLedgerPanelProps["onSaveRecord"];
  remove: (id: string) => void;
  setNotice: (notice: Notice | null) => void;
}>) {
  const [queue, setQueue] = useState<string[]>([]);
  const [asking, setAsking] = useState<AiDraftSuggestion | null>(null);
  const approved = useRef(new Set<string>());
  const saved = useRef<AiDraftSuggestion[]>([]);

  const persist = (suggestion: AiDraftSuggestion): string | null => {
    if (!suggestion.draft) return null;
    let created: LocalAccount[] = [];
    if (suggestion.newAccount || suggestion.newCategory || suggestion.newTransferAccount) {
      if (!onResolveNewEntities) return t("ai.newEntityFirst");
      const resolved = onResolveNewEntities(suggestion);
      if (resolved === false) return t("ai.newEntityFailed");
      created = resolved;
    }
    return onSaveRecord(suggestion.draft, created);
  };

  useEffect(() => {
    if (queue.length === 0 || asking) return;
    const [id, ...rest] = queue;
    const suggestion = suggestions.find((candidate) => candidate.id === id);
    if (suggestion && needsNewEntityAsk(suggestion, entityPolicy) && !approved.current.has(id)) {
      setAsking(suggestion);
      return;
    }
    const problem = suggestion ? persist(suggestion) : null;
    if (problem !== null) {
      setQueue([]);
      setNotice({ tone: "error", text: problem });
      return;
    }
    if (suggestion) {
      saved.current.push(suggestion);
      remove(id);
    }
    setQueue(rest);
    if (rest.length === 0 && saved.current.length > 0) {
      const total = batchTotal(saved.current);
      const count = saved.current.length;
      setNotice({ tone: "saved", text: total ? t("ai.savedTotal", { count, total }) : t("ai.savedCount", { count }), undo: [...saved.current] });
    }
    // The queue alone drives this: the callbacks change on every render, and
    // each pass has to use the ones from the render it runs in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, asking]);

  return {
    asking,
    start: (ids: string[]) => {
      setNotice(null);
      saved.current = [];
      setQueue(ids);
    },
    approve: () => {
      if (asking) approved.current.add(asking.id);
      setAsking(null);
    },
    cancel: () => {
      setQueue([]);
      setAsking(null);
    },
  };
}

type SelectedImage = { name: string; dataUrl: string };

// Once there is something to ask about, the example says that asking works too.
const EXAMPLES = ["ai.exampleSentence", "ai.exampleFix", "ai.exampleAsk"] as const;

function CaptureComposer({ compact, example, speech, loading, text, onTextChange, image, onImageChange, onSubmit }: Readonly<{
  compact: boolean;
  example: string;
  speech: SentenceSpeech;
  loading: boolean;
  text: string;
  onTextChange: (value: string) => void;
  image: SelectedImage | null;
  onImageChange: (image: SelectedImage | null) => void;
  onSubmit: () => void;
}>) {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speaking = speech.phase !== "idle";

  const handleImageSelection = (file: File | undefined) => {
    onImageChange(null);
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      // readAsDataURL always resolves to a string; guard the union type.
      const { result } = reader;
      if (typeof result !== "string") return;
      // Downscale large photos so the request stays within the edge-function
      // body limit (base64 inflates ~33%). downscaleImage never rejects, so
      // the follow-up cannot fail silently.
      void downscaleImage(result, 1600, 0.82).then((dataUrl) => onImageChange({ name: file.name, dataUrl }));
    };
    reader.readAsDataURL(file);
  };

  const status = loading
    ? t("ai.recognizing")
    : { idle: compact ? t("ai.sayMore") : t("ai.micHint"), starting: t("ai.micStarting"), listening: t("ai.micListeningHint") }[speech.phase];

  return (
    <form
      className={`capture-composer ${compact ? "compact" : ""} ${speaking ? "speaking" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="capture-mic-stage">
        <button
          className={`capture-mic ${speech.phase}`}
          type="button"
          aria-pressed={speaking}
          aria-label={speaking ? t("ai.stopListening") : t("ai.sayIt")}
          disabled={loading}
          onClick={speech.toggle}
        >
          {speaking ? <Square size={compact ? 20 : 30} fill="currentColor" aria-hidden="true" /> : <Mic size={compact ? 24 : 40} aria-hidden="true" />}
        </button>
        <p className="capture-mic-status" aria-live="polite">{status}</p>
        {speech.liveText ? <p className="capture-live">{speech.liveText}</p> : null}
        {!compact && !speaking && !text ? <p className="capture-example">{example}</p> : null}
      </div>
      <div className="capture-typing">
        <label className="visually-hidden" htmlFor="ai-ledger-input">{t("ai.inputLabel")}</label>
        <button className="capture-photo" type="button" aria-label={t("ai.takeReceipt")} title={t("ai.takeReceipt")} onClick={() => fileInputRef.current?.click()}>
          <ImagePlus size={20} aria-hidden="true" />
        </button>
        <textarea
          id="ai-ledger-input"
          rows={1}
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends; while an input method is composing it picks a word.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onSubmit();
          }}
          placeholder={t("ai.inputPlaceholder")}
        />
        <button className="capture-send" type="submit" aria-label={t("ai.generateDraft")} disabled={loading || (!text.trim() && !image)}>
          <ArrowUp size={20} aria-hidden="true" />
        </button>
        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            handleImageSelection(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {image ? (
        <p className="capture-image">
          <span>{t("ai.selectedImage", { name: image.name })}</span>
          <button type="button" aria-label={t("ai.removeImage")} onClick={() => onImageChange(null)}><X size={16} aria-hidden="true" /></button>
        </p>
      ) : null}
    </form>
  );
}

function AskNewEntitiesDialog({
  suggestion,
  onApprove,
  onCancel,
}: Readonly<{
  suggestion: AiDraftSuggestion;
  onApprove: () => void;
  onCancel: () => void;
}>) {
  const { t } = useI18n();
  const entities = [
    suggestion.newAccount ? t("ai.accountQuote", { name: suggestion.newAccount }) : "",
    suggestion.newTransferAccount ? t("ai.accountQuote", { name: suggestion.newTransferAccount }) : "",
    suggestion.newCategory ? t("ai.categoryQuote", { name: suggestion.newCategory }) : "",
  ].filter(Boolean).join(t("common.and"));
  return (
    <dialog className="ask-new-entities" open aria-label={t("ai.newEntitiesDialogAria")}>
      <p>
        {t("ai.newEntitiesQuestion", { entities })}
      </p>
      <div className="record-actions">
        <button className="primary-action" type="button" onClick={onApprove}>
          {t("ai.createAndWrite")}
        </button>
        <button className="secondary-action" type="button" onClick={onCancel}>
          {t("ai.cancel")}
        </button>
      </div>
    </dialog>
  );
}

async function downscaleImage(dataUrl: string, maxDimension: number, quality: number): Promise<string> {
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image-load-failed"));
      img.src = dataUrl;
    });
    const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
    if (scale >= 1) return dataUrl;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return dataUrl;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } catch {
    return dataUrl;
  }
}

import { useEffect, useMemo, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { t } from "../i18n";
import { useI18n } from "../i18n/react";
import type { TransactionDraft } from "../appShell/drafts";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { BudgetNote } from "../overview/BudgetNote";
import { isAiConfigured } from "./config";
import { aiIsResting, noteAiResult } from "./availability";
import { requestAiJson } from "./client";
import { DEFAULT_AI_ENTITY_POLICY, type AiEntityPolicy } from "./entityPolicy";
import {
  buildFieldCorrectionSystemPrompt,
  buildModeBDraft,
  canSkipField,
  localToday,
  modeBFieldLabel,
  modeBFieldPrompt,
  modeBStepsFor,
  parseFieldCorrection,
  parseSpokenDate,
  type ModeBField,
} from "./modeB";
import { readPendingSteps, writePendingSteps } from "./pendingCapture";
import type { NewEntityCarrier } from "./parse";
import { readSpokenField } from "./spokenField";
import { speechRecognition, type SpeechRecognitionLike } from "./speech";

export type ModeBPanelProps = Readonly<{
  accounts: Array<{ name: string; currency: string }>;
  categories: string[];
  // Filled in when the account step opens: the account used last.
  defaultAccount?: string;
  entityPolicy?: AiEntityPolicy;
  // Creates the not-yet-existing accounts/categories the user mentioned
  // (ADR 0012), right before the confirmed write. Returns the created
  // accounts, or false when creation fails.
  onResolveNewEntities?: (suggestion: NewEntityCarrier) => LocalAccount[] | false;
  // Writes the official record. extraAccounts carries the accounts created
  // for this write so validation sees them before the caller re-renders.
  onSaveRecord: (draft: TransactionDraft, extraAccounts?: LocalAccount[]) => string | null;
  onSaveDraft?: (draft: TransactionDraft) => void;
  // Takes back the record that was just saved.
  onUndoSave?: (draftIds: string[]) => void;
  onOpenLedger?: () => void;
  // Everything recorded, to say what is left of the budget after a save.
  records?: readonly LocalLedgerRecord[];
}>;

// One field is one short answer; past this, typing it is faster than waiting.
const FIELD_TIMEOUT_MS = 8_000;

function micNoteText(
  starting: boolean,
  listening: boolean,
  hasTranscript: boolean,
  corrected: string | null,
  inputValue: string,
): string {
  if (starting) return t("ai.micStarting");
  if (listening) return t("ai.micListening");
  if (hasTranscript) return t("ai.micCorrected", { value: corrected ?? inputValue });
  return t("ai.micIdle");
}

// Speech engine state: microphone toggling, interim/final transcripts, and
// the single-field AI correction call (ADR 0010). Calls back with the raw
// transcript and the AI-corrected text ("" when AI is off or failed).
function useModeBSpeech({
  configured,
  currentField,
  accounts,
  categories,
  entityPolicy,
  onTranscript,
  onError,
}: Readonly<{
  configured: boolean;
  currentField: ModeBField;
  accounts: ModeBPanelProps["accounts"];
  categories: string[];
  entityPolicy: AiEntityPolicy;
  onTranscript: (field: ModeBField, raw: string, corrected: string) => void;
  onError: (message: string) => void;
}>) {
  const [transcript, setTranscript] = useState("");
  // Interim speech text shown while listening (the final result replaces it).
  const [liveText, setLiveText] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [listening, setListening] = useState(false);
  // True from the click until the engine's onstart fires: the browser may
  // take a few seconds to load the speech model / grant the microphone, and
  // during that window nothing is being recorded yet.
  const [starting, setStarting] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Stop any in-flight speech session when the panel unmounts.
  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
    };
  }, []);

  const applyTranscript = (field: ModeBField, raw: string) => {
    setTranscript(raw);
    const today = localToday();
    // Most answers are plain enough to read here, with no wait and nothing sent.
    const read = readSpokenField(field, raw, { accounts, categories, today });
    if (read) {
      onTranscript(field, raw, read);
      return;
    }
    if (!configured) {
      onTranscript(field, raw, "");
      return;
    }
    // The model failed a moment ago: what was heard goes in as it is.
    if (aiIsResting()) {
      onTranscript(field, raw, "");
      return;
    }
    setCorrecting(true);
    requestAiJson({
      system: buildFieldCorrectionSystemPrompt(field, { accounts, categories, today, entityPolicy }),
      user: raw,
      timeoutMs: FIELD_TIMEOUT_MS,
    })
      .then((result) => {
        noteAiResult(result.ok);
        onTranscript(field, raw, result.ok ? parseFieldCorrection(result.data) : "");
      })
      .catch(() => onTranscript(field, raw, ""))
      .finally(() => setCorrecting(false));
  };

  const { t } = useI18n();
  const toggleListening = () => {
    const Ctor = speechRecognition();
    if (!Ctor) {
      onError(t("ai.speechUnsupportedB"));
      return;
    }
    if (listening || starting) {
      recognitionRef.current?.stop();
      return;
    }
    // Reuse the previous recognition instance when possible: the browser
    // loads the speech model on the first start, so a warm instance begins
    // hearing almost immediately on later clicks. Some engines reject
    // restarting the same object, so fall back to a fresh one.
    const recognition: SpeechRecognitionLike = recognitionRef.current ?? new Ctor();
    recognition.lang = "zh-TW";
    // Interim results stream the words as they are heard; the final result
    // (the last item, flagged isFinal) drives the correction flow.
    recognition.interimResults = true;
    // The latest interim text, so a session that ends without a final result
    // (some engines never flag the last item isFinal) still fills the field.
    let lastInterim = "";
    recognition.onstart = () => setStarting(false);
    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const text = last?.[0]?.transcript ?? "";
      if (last?.isFinal) {
        lastInterim = "";
        setLiveText("");
        applyTranscript(currentField, text);
      } else {
        lastInterim = text;
        setLiveText(text);
      }
    };
    recognition.onend = () => {
      setListening(false);
      setStarting(false);
      // The engine ended without flagging a final result; promote the last
      // interim words so the spoken value is still applied (e.g. 念「昨天」
      // 後停頓,Chrome 常見只送 interim 就結束)。
      if (lastInterim.trim()) {
        const pending = lastInterim;
        lastInterim = "";
        setLiveText("");
        applyTranscript(currentField, pending);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setStarting(false);
      setLiveText("");
      onError(t("ai.speechFailed"));
    };
    recognitionRef.current = recognition;
    setLiveText("");
    setStarting(true);
    setListening(true);
    try {
      recognition.start();
    } catch {
      // The reused instance may be in a state the engine rejects (e.g. a
      // previous session errored out); start over with a fresh one.
      const fresh = new Ctor();
      recognitionRef.current = fresh;
      fresh.lang = "zh-TW";
      fresh.interimResults = true;
      fresh.onstart = () => setStarting(false);
      fresh.onresult = recognition.onresult;
      fresh.onend = recognition.onend;
      fresh.onerror = recognition.onerror;
      fresh.start();
    }
  };

  const clearTranscript = () => {
    setTranscript("");
    setLiveText("");
  };

  return { listening, starting, liveText, transcript, correcting, toggleListening, clearTranscript };
}

// The step-by-step capture state: the filled values, the current step, the
// editable input, and the confirm/save flows. Kept separate from the speech
// engine so each unit stays small and testable.
function useModeBCapture({
  accounts,
  categories,
  defaultAccount,
  entityPolicy,
  onResolveNewEntities,
  onSaveRecord,
  onSaveDraft,
  onUndoSave,
}: Readonly<{
  accounts: ModeBPanelProps["accounts"];
  categories: string[];
  defaultAccount?: string;
  entityPolicy: AiEntityPolicy;
  onResolveNewEntities: ModeBPanelProps["onResolveNewEntities"];
  onSaveRecord: ModeBPanelProps["onSaveRecord"];
  onSaveDraft: ModeBPanelProps["onSaveDraft"];
  onUndoSave: ModeBPanelProps["onUndoSave"];
}>) {
  const { t } = useI18n();
  // What most entries say for these fields. Filled in beforehand, so an
  // ordinary expense of today is a tap per field instead of a sentence.
  const usual = (field: ModeBField | undefined): string => {
    if (field === "date") return localToday();
    if (field === "kind") return t("kind.expense");
    return field === "account" ? defaultAccount ?? "" : "";
  };
  const [pending] = useState(readPendingSteps);
  const [values, setValues] = useState(pending.values);
  const [step, setStep] = useState(pending.step);
  const [inputValue, setInputValue] = useState(() => {
    const field = modeBStepsFor(pending.values.kind)[pending.step];
    return pending.values[field] ?? usual(field);
  });
  const [corrected, setCorrected] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Which completion banner is showing after a confirmed write.
  const [done, setDone] = useState<"" | "saved" | "draft">("");
  const [savedId, setSavedId] = useState("");

  // Answers survive leaving the page; what is saved no longer waits.
  useEffect(() => writePendingSteps(done ? { values: {}, step: 0 } : { values, step }), [done, step, values]);

  const steps = useMemo(() => modeBStepsFor(values.kind), [values.kind]);
  const isComplete = step >= steps.length;
  const currentField = steps[Math.min(step, steps.length - 1)];

  // The date field is a native date picker that only accepts YYYY-MM-DD, so a
  // spoken date (or a typed one in the offline fallback) must be resolved
  // locally before it can be filled. Other fields accept the raw value.
  const handleTranscript = (field: ModeBField, raw: string, correctedText: string) => {
    let value = correctedText || raw;
    if (!correctedText && field === "date") {
      value = parseSpokenDate(raw, localToday()) ?? "";
    }
    setCorrected(value || raw);
    setInputValue(value);
  };

  const enterField = (index: number) => {
    setStep(index);
    setInputValue(values[steps[index]] ?? usual(steps[index]));
    setCorrected(null);
    setError("");
  };

  const confirmField = () => {
    const value = inputValue.trim();
    if (!value && !canSkipField(currentField, values.kind)) {
      setError(t("ai.fieldBlank"));
      return;
    }
    const field = currentField;
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);
    // The step list re-computes when the kind changes (a transfer inserts a
    // destination step and drops the category step); the counter advancing
    // by one still lands on the right next field.
    setStep((current) => current + 1);
    setInputValue(usual(modeBStepsFor(nextValues.kind)[step + 1]));
    setCorrected(null);
    setError("");
  };

  const retryField = () => {
    setInputValue("");
    setCorrected(null);
  };

  const resetAll = () => {
    setValues({});
    setStep(0);
    setInputValue(usual("date"));
    setCorrected(null);
    setError("");
    setDone("");
  };

  const save = () => {
    setError("");
    const today = localToday();
    const result = buildModeBDraft(values, accounts, categories, today, entityPolicy);
    if (!result.draft) {
      setError(t("ai.fieldIssues", { issues: result.issues.join(" ") }));
      return;
    }
    const needsCreation = Boolean(result.newAccount || result.newCategory || result.newTransferAccount);
    let created: LocalAccount[] = [];
    if (needsCreation) {
      if (!onResolveNewEntities) {
        setError(t("ai.newEntityFirstB"));
        return;
      }
      const resolved = onResolveNewEntities({
        newAccount: result.newAccount,
        newCategory: result.newCategory,
        newTransferAccount: result.newTransferAccount,
      });
      if (resolved === false) {
        setError(t("ai.newEntityFailed"));
        return;
      }
      created = resolved;
    }
    const saveReason = onSaveRecord(result.draft, created);
    if (saveReason !== null) {
      setError(saveReason);
      return;
    }
    setSavedId(result.draft.id);
    setDone("saved");
  };

  // Back to the summary with every field as it was, ready to be corrected.
  const undoSave = () => {
    onUndoSave?.([savedId]);
    setDone("");
  };

  const saveDraft = () => {
    setError("");
    if (!onSaveDraft) return;
    const today = localToday();
    const result = buildModeBDraft(values, accounts, categories, today, entityPolicy);
    if (!result.draft) {
      setError(t("ai.fieldIssues", { issues: result.issues.join(" ") }));
      return;
    }
    onSaveDraft(result.draft);
    setDone("draft");
  };

  return {
    values,
    step,
    steps,
    isComplete,
    currentField,
    inputValue,
    setInputValue,
    corrected,
    error,
    done,
    canSaveDraft: Boolean(onSaveDraft),
    enterField,
    confirmField,
    retryField,
    resetAll,
    save,
    undoSave,
    saveDraft,
    handleTranscript,
    setError,
  };
}

export function ModeBPanel({
  accounts,
  categories,
  defaultAccount,
  entityPolicy = DEFAULT_AI_ENTITY_POLICY,
  onResolveNewEntities,
  onSaveRecord,
  onSaveDraft,
  onUndoSave,
  onOpenLedger,
  records = [],
}: ModeBPanelProps) {
  const { t } = useI18n();
  const configured = isAiConfigured();
  const capture = useModeBCapture({ accounts, categories, defaultAccount, entityPolicy, onResolveNewEntities, onSaveRecord, onSaveDraft, onUndoSave });
  const speech = useModeBSpeech({
    configured,
    currentField: capture.currentField,
    accounts,
    categories,
    entityPolicy,
    onTranscript: capture.handleTranscript,
    onError: capture.setError,
  });
  const hasTranscript = speech.transcript !== "";
  const micNote = micNoteText(speech.starting, speech.listening, hasTranscript, capture.corrected, capture.inputValue);

  if (capture.done) {
    return (
      <ModeBDoneView
        done={capture.done}
        records={records}
        onReset={() => {
          capture.resetAll();
          speech.clearTranscript();
        }}
        onUndo={capture.done === "saved" && onUndoSave ? capture.undoSave : undefined}
        onOpenLedger={onOpenLedger}
      />
    );
  }

  return (
    <div className="mode-b-panel">
      <p className="field-help">
        {t("ai.modeBIntro")}
      </p>
      {!configured ? (
        <output className="inline-message">{t("ai.notConfiguredB")}</output>
      ) : null}

      <ModeBProgress steps={capture.steps} step={capture.step} values={capture.values} />

      {!capture.isComplete ? (
        <ModeBStage
          step={capture.step}
          steps={capture.steps}
          currentField={capture.currentField}
          transcript={speech.transcript}
          liveText={speech.liveText}
          listening={speech.listening}
          starting={speech.starting}
          correcting={speech.correcting}
          micNote={micNote}
          inputValue={capture.inputValue}
          canSkip={canSkipField(capture.currentField, capture.values.kind)}
          onToggleListening={speech.toggleListening}
          onInputChange={capture.setInputValue}
          onRetry={() => {
            capture.retryField();
            speech.clearTranscript();
          }}
          onConfirm={capture.confirmField}
        />
      ) : (
        <ModeBSummaryView
          steps={capture.steps}
          values={capture.values}
          onSave={capture.save}
          onSaveDraft={capture.canSaveDraft ? capture.saveDraft : undefined}
          onBack={() => {
            capture.enterField(capture.steps.length - 1);
            speech.clearTranscript();
          }}
        />
      )}
      {capture.error ? <p className="auth-message" role="alert">{capture.error}</p> : null}
    </div>
  );
}

function ModeBProgress({
  steps,
  step,
  values,
}: Readonly<{
  steps: ModeBField[];
  step: number;
  values: Partial<Record<ModeBField, string>>;
}>) {
  const { t } = useI18n();
  return (
    <>
      <div className="mode-b-progress" aria-hidden="true">
        {steps.map((field, index) => (
          <div
            className={`mode-b-p${index < step ? " done" : ""}${index === step ? " now" : ""}`}
            key={field}
          />
        ))}
      </div>

      <div className="mode-b-filled" aria-label={t("ai.filledAria")}>
        {steps.slice(0, step).map((field) => (
          <span className="mode-b-chip" key={field}>
            <span>{modeBFieldLabel(field)}</span>
            <b>{values[field] || t("ai.leftBlank")}</b>
          </span>
        ))}
      </div>
    </>
  );
}

function ModeBDoneView({ done, records, onReset, onUndo, onOpenLedger }: Readonly<{
  done: "saved" | "draft";
  records: readonly LocalLedgerRecord[];
  onReset: () => void;
  onUndo?: () => void;
  onOpenLedger?: () => void;
}>) {
  const { t } = useI18n();
  return (
    <div className="mode-b-panel">
      <div className="mode-b-done">
        <span className="mode-b-done-icon">✓</span>
        <p>{done === "saved" ? t("ai.confirmedWritten") : t("ai.savedToQueue")}</p>
        {done === "saved" ? <BudgetNote records={records} /> : null}
        <button className="primary-action" type="button" onClick={onReset}>
          {t("ai.recordAnother")}
        </button>
        <div className="mode-b-done-links">
          {onUndo ? <button className="quiet-action" type="button" onClick={onUndo}>{t("ai.undo")}</button> : null}
          {onOpenLedger ? <button className="quiet-action" type="button" onClick={onOpenLedger}>{t("ai.openLedger")}</button> : null}
        </div>
      </div>
    </div>
  );
}

function ModeBStage({
  step,
  steps,
  currentField,
  transcript,
  liveText,
  listening,
  starting,
  correcting,
  micNote,
  inputValue,
  canSkip,
  onToggleListening,
  onInputChange,
  onRetry,
  onConfirm,
}: Readonly<{
  step: number;
  steps: ModeBField[];
  currentField: ModeBField;
  transcript: string;
  liveText: string;
  listening: boolean;
  starting: boolean;
  correcting: boolean;
  micNote: string;
  inputValue: string;
  canSkip: boolean;
  onToggleListening: () => void;
  onInputChange: (value: string) => void;
  onRetry: () => void;
  onConfirm: () => void;
}>) {
  const { t } = useI18n();
  const hasTranscript = transcript !== "";
  return (
    <>
      <div className="mode-b-stage">
        <p className="mode-b-step">{t("ai.stepCount", { step: step + 1, total: steps.length })}</p>
        <p className="mode-b-field-name">{modeBFieldLabel(currentField)}</p>
        <p className="mode-b-hint">{modeBFieldPrompt(currentField)}</p>
        <ModeBMicControl
          listening={listening}
          starting={starting}
          liveText={liveText}
          micNote={micNote}
          onToggle={onToggleListening}
        />
      </div>
      <ModeBResultRow
        currentField={currentField}
        transcript={transcript}
        inputValue={inputValue}
        correcting={correcting}
        onInputChange={onInputChange}
      />
      <ModeBStageActions
        hasTranscript={hasTranscript}
        listening={listening}
        correcting={correcting}
        inputValue={inputValue}
        canSkip={canSkip}
        onRetry={onRetry}
        onConfirm={onConfirm}
      />
    </>
  );
}

function ModeBMicControl({
  listening,
  starting,
  liveText,
  micNote,
  onToggle,
}: Readonly<{
  listening: boolean;
  starting: boolean;
  liveText: string;
  micNote: string;
  onToggle: () => void;
}>) {
  const { t } = useI18n();
  const active = listening || starting;
  return (
    <div className="mode-b-mic-wrap">
      <div className={`mode-b-ring${active ? " pulse" : ""}`} />
      <button
        className={`mode-b-mic${active ? " listening" : ""}`}
        type="button"
        aria-label={active ? t("ai.stopListening") : t("ai.sayIt")}
        onClick={onToggle}
      >
        <Mic size={36} aria-hidden="true" />
      </button>
      <div className={`mode-b-wave${listening ? " on" : ""}`} aria-hidden="true">
        <i /><i /><i /><i /><i /><i /><i />
      </div>
      <p className={`mode-b-live${liveText ? " on" : ""}`} aria-live="polite">{liveText}</p>
      <p className={`mode-b-note${active ? " listening" : ""}`}>{micNote}</p>
    </div>
  );
}

function ModeBResultRow({
  currentField,
  transcript,
  inputValue,
  correcting,
  onInputChange,
}: Readonly<{
  currentField: ModeBField;
  transcript: string;
  inputValue: string;
  correcting: boolean;
  onInputChange: (value: string) => void;
}>) {
  const { t } = useI18n();
  const isDate = currentField === "date";
  return (
    <div className="mode-b-result">
      <div className="mode-b-row">
        <span className="mode-b-tag raw">{t("ai.heard")}</span>
        <span className="mode-b-txt" aria-live="polite">{transcript || "—"}</span>
      </div>
      <div className="mode-b-row ai-row">
        <span className="mode-b-tag ai">{t("ai.aiCorrected")}</span>
        <input
          id="mode-b-input"
          className="mode-b-input"
          type={isDate ? "date" : "text"}
          value={inputValue}
          aria-label={modeBFieldLabel(currentField)}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={isDate ? undefined : t("ai.typePlaceholder")}
        />
      </div>
      <p className="mode-b-ai-note">{t("ai.correctionNote")}</p>
      {correcting ? <p className="field-help">{t("ai.correcting")}</p> : null}
    </div>
  );
}

function ModeBStageActions({
  hasTranscript,
  listening,
  correcting,
  inputValue,
  canSkip,
  onRetry,
  onConfirm,
}: Readonly<{
  hasTranscript: boolean;
  listening: boolean;
  correcting: boolean;
  inputValue: string;
  canSkip: boolean;
  onRetry: () => void;
  onConfirm: () => void;
}>) {
  const { t } = useI18n();
  return (
    <div className="mode-b-actions">
      <button className="secondary-action" type="button" onClick={onRetry} disabled={!hasTranscript || listening}>
        {t("ai.sayAgain")}
      </button>
      <button className="primary-action" type="button" onClick={onConfirm} disabled={(!inputValue.trim() && !canSkip) || listening || correcting}>
        {t(inputValue.trim() || !canSkip ? "ai.fillField" : "ai.skipField")}
      </button>
    </div>
  );
}

function ModeBSummaryView({
  steps,
  values,
  onSave,
  onSaveDraft,
  onBack,
}: Readonly<{
  steps: ModeBField[];
  values: Partial<Record<ModeBField, string>>;
  onSave: () => void;
  onSaveDraft?: () => void;
  onBack: () => void;
}>) {
  const { t } = useI18n();
  return (
    <div className="mode-b-summary">
      <h2>{t("ai.confirmRecord")}</h2>
      <div className="mode-b-summary-list">
        {steps.map((field) => (
          <div className="mode-b-s-row" key={field}>
            <dt>{modeBFieldLabel(field)}</dt>
            <dd>{values[field] || t("ai.leftBlank")}</dd>
          </div>
        ))}
      </div>
      <div className="mode-b-actions">
        <button className="primary-action" type="button" onClick={onSave}>
          {t("ai.confirmWriteB")}
        </button>
        {onSaveDraft ? (
          <button className="secondary-action" type="button" onClick={onSaveDraft}>
            {t("ai.saveDraftB")}
          </button>
        ) : null}
        <button className="secondary-action" type="button" onClick={onBack}>
          {t("ai.backToEdit")}
        </button>
      </div>
    </div>
  );
}

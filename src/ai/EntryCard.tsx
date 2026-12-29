import { CategoryOptions } from "../manualLedger/CategoryOptions";
import { useId } from "react";
import { ChevronDown, X } from "lucide-react";
import { t } from "../i18n";
import { useI18n } from "../i18n/react";
import { friendlyDate } from "../appShell/dates";
import { missingCounterpartyLabel, missingItemNameLabel, repeatEveryFields, type RepeatEvery } from "../appShell/drafts";
import { RepeatEveryOptions } from "../manualLedger/RepeatEveryOptions";
import { accountsToOffer } from "../manualLedger/accounts";
import { formatAmountString } from "../manualLedger/money";
import { CategoryTile } from "../taxonomy/CategoryTile";
import { InferredSpan, NewEntityTag } from "./fieldBlocks";
import type { AiDraftSuggestion, AiSuggestionInput } from "./parse";

const KINDS = ["expense", "income", "transfer"] as const;
type Kind = (typeof KINDS)[number];

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

export function kindOf(suggestion: AiDraftSuggestion): Kind | null {
  const kind = suggestion.draft?.kind ?? (text(suggestion.input.kind) || "expense");
  // An entry tied to an expense is written as a refund; the user still says 收入.
  if (suggestion.draft?.kind === "refund") return "income";
  return KINDS.find((candidate) => candidate === kind) ?? null;
}

// A field is inferred when the parser reported which fields were stated and
// this one is not among them. Without that report nothing is marked.
function isInferred(input: AiSuggestionInput, field: string): boolean {
  return Array.isArray(input.explicit) && !input.explicit.includes(field);
}

export function hasInferredField(suggestion: AiDraftSuggestion): boolean {
  return ["account", "category"].some((field) => text(suggestion.input[field as keyof AiSuggestionInput]) !== "" && isInferred(suggestion.input, field));
}

type EntryValues = {
  date: string;
  account: string;
  transferAccount: string;
  category: string;
  counterparty: string;
  itemName: string;
  amount: string;
};

// The draft holds the normalized values; a rejected entry has no draft, so its
// raw input is shown and stays editable.
function valuesOf(suggestion: AiDraftSuggestion): EntryValues {
  const { draft, input } = suggestion;
  if (!draft) {
    return {
      date: text(input.date),
      account: text(input.account),
      transferAccount: text(input.transferAccount),
      category: text(input.category),
      counterparty: text(input.counterparty),
      itemName: text(input.itemName),
      amount: text(input.amount) || text(input.transferAmount),
    };
  }
  return {
    date: draft.date,
    account: draft.account,
    transferAccount: draft.transferAccount,
    category: draft.category,
    counterparty: draft.counterparty === missingCounterpartyLabel ? "" : draft.counterparty,
    itemName: draft.itemName === missingItemNameLabel ? "" : draft.itemName,
    amount: draft.amount,
  };
}

function everyOf({ draft, input }: AiDraftSuggestion): RepeatEvery {
  return repeatEveryFields(draft?.repeatEvery ?? input.repeatEvery).repeatEvery ?? "month";
}

function repeatsOf({ draft, input }: AiDraftSuggestion): string {
  return draft?.recurrenceChoice ?? (text(input.repeats) || "current-cycle-only");
}

export type EntryCardProps = Readonly<{
  suggestion: AiDraftSuggestion;
  today: string;
  open: boolean;
  accounts: ReadonlyArray<{ name: string; closedAt?: string }>;
  categories: readonly string[];
  /** Said when the entry seems to be in the ledger already. */
  warning?: string;
  /** The expense this money seems to be back for, and whether it counts as that. */
  paidBack?: Readonly<{ label: string; on: boolean; onChange: (on: boolean) => void }>;
  onToggle: () => void;
  onEdit: (patch: Partial<AiSuggestionInput>) => void;
  onRemove: () => void;
  onApplyToForm?: () => void;
}>;

type Detail = { key: string; value: string; inferred: boolean; badge?: string };

/** What the closed card says under the name of the entry. */
function detailsOf(suggestion: AiDraftSuggestion, values: EntryValues, today: string): Detail[] {
  const { input, newAccount, newTransferAccount, newCategory } = suggestion;
  const badge = (isNew: unknown, key: string) => isNew ? t(key) : undefined;
  const repeats = repeatsOf(suggestion);
  const places: Detail[] = kindOf(suggestion) === "transfer"
    ? [{
      key: "account",
      value: `${values.account || "?"} → ${values.transferAccount || "?"}`,
      inferred: isInferred(input, "account"),
      badge: badge(newAccount || newTransferAccount, "ai.accountNotExist"),
    }]
    : [
      { key: "category", value: values.category, inferred: isInferred(input, "category"), badge: badge(newCategory, "ai.categoryNotExist") },
      { key: "account", value: values.account, inferred: isInferred(input, "account"), badge: badge(newAccount, "ai.accountNotExist") },
    ];
  return [
    { key: "date", value: friendlyDate(values.date || today, today), inferred: false },
    ...places,
    ...(repeats === "current-cycle-only" ? [] : [{ key: "repeats", value: t(repeats === "auto-record-next-cycle" ? "ai.repeatsAuto" : "ai.repeatsAsk", { every: t(`repeat.every.${everyOf(suggestion)}`) }), inferred: false }]),
    ...(values.itemName ? [{ key: "counterparty", value: values.counterparty, inferred: false }] : []),
    { key: "note", value: text(input.note), inferred: false },
  ].filter((detail) => detail.value);
}

/**
 * One entry before it is saved. Closed, it reads like the ledger row it will
 * become; open, every field is a real control, so fixing a wrong guess is one
 * tap on the value and never a trip to another page.
 */
export function EntryCard({ suggestion, today, open, accounts, categories, warning, paidBack, onToggle, onEdit, onRemove, onApplyToForm }: EntryCardProps) {
  const { t } = useI18n();
  const editorId = useId();
  const kind = kindOf(suggestion);
  const values = valuesOf(suggestion);
  const saidKind = kind ? t(`kind.${kind}`) : t("ai.unknownKind");
  const kindName = suggestion.draft?.kind === "refund" ? t("kind.refund") : saidKind;
  const title = values.itemName || values.counterparty || (kind === "transfer" ? kindName : values.category) || t("ai.untitledEntry");
  const currency = suggestion.draft?.currency ?? (text(suggestion.input.currency) || "TWD");
  const expanded = open || !suggestion.ok;

  const details = detailsOf(suggestion, values, today);

  return (
    <article className={`entry-card ${suggestion.ok ? "" : "needs-input"}`}>
      <div className="entry-card-top">
        <button
          className="entry-card-summary"
          type="button"
          aria-expanded={expanded}
          aria-controls={editorId}
          aria-label={t("ai.editEntryAria", { name: title })}
          onClick={onToggle}
        >
          <CategoryTile category={values.category} kind={kind ?? undefined} size={36} />
          <span className="entry-card-title">{title}</span>
          <span className={`entry-card-amount ${kind === "income" ? "income" : ""}`}>
            {values.amount && kind === "income" ? "+" : ""}{values.amount ? formatAmountString(values.amount, currency) : t("ai.amountNeeded")}
          </span>
          <span className="entry-card-meta">
            {kind === "expense" ? null : <span>{kindName}</span>}
            {details.map((detail) => (
              <span key={detail.key}>
                <InferredSpan inferred={detail.inferred}>{detail.value}</InferredSpan>
                {detail.badge ? <NewEntityTag label={detail.badge} /> : null}
              </span>
            ))}
          </span>
          <ChevronDown className="entry-card-chevron" size={18} aria-hidden="true" />
        </button>
        <button className="entry-card-remove" type="button" aria-label={t("ai.removeEntryAria", { name: title })} onClick={onRemove}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {warning ? <p className="entry-card-warning">{warning}</p> : null}
      {paidBack ? (
        <label className="entry-card-refund" htmlFor={`${editorId}-refund`}>
          <input id={`${editorId}-refund`} type="checkbox" checked={paidBack.on} onChange={(event) => paidBack.onChange(event.target.checked)} />
          <span>{paidBack.label}</span>
        </label>
      ) : null}
      {suggestion.issues.length > 0 ? (
        <ul className="ai-issues">
          {suggestion.issues.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>
      ) : null}
      {expanded ? (
        <EntryEditor
          id={editorId}
          kind={kind}
          values={values}
          repeats={repeatsOf(suggestion)}
          every={everyOf(suggestion)}
          accounts={accounts}
          categories={categories}
          onEdit={onEdit}
          onApplyToForm={onApplyToForm}
        />
      ) : null}
    </article>
  );
}

function EntryEditor({ id, kind, values, repeats, every, accounts, categories, onEdit, onApplyToForm }: Readonly<{
  id: string;
  kind: Kind | null;
  values: EntryValues;
  repeats: string;
  every: RepeatEvery;
  accounts: ReadonlyArray<{ name: string; closedAt?: string }>;
  categories: readonly string[];
  onEdit: (patch: Partial<AiSuggestionInput>) => void;
  onApplyToForm?: () => void;
}>) {
  const { t } = useI18n();
  const accountNames = accountsToOffer(accounts, values.account, values.transferAccount).map((account) => account.name);
  return (
    <div className="entry-editor" id={id}>
      <fieldset className="entry-kind">
        <legend className="visually-hidden">{t("ai.field.kind")}</legend>
        {KINDS.map((option) => (
          <button key={option} type="button" aria-pressed={kind === option} onClick={() => onEdit({ kind: option })}>
            {t(`kind.${option}`)}
          </button>
        ))}
      </fieldset>
      <EntryField id={`${id}-amount`} label={t("ai.field.amount")}>
        <input id={`${id}-amount`} inputMode="decimal" autoComplete="off" value={values.amount} onChange={(event) => onEdit({ amount: event.target.value, transferAmount: "" })} />
      </EntryField>
      <EntryField id={`${id}-item`} label={t("ai.field.itemName")}>
        <input id={`${id}-item`} autoComplete="off" value={values.itemName} onChange={(event) => onEdit({ itemName: event.target.value })} />
      </EntryField>
      {kind === "transfer" ? null : (
        <EntrySelect id={`${id}-category`} label={t("ai.field.category")} value={values.category} options={categories} onChange={(category) => onEdit({ category })} />
      )}
      <EntrySelect
        id={`${id}-account`}
        label={kind === "transfer" ? t("ai.field.sourceAccount") : t("ai.field.account")}
        value={values.account}
        options={accountNames}
        onChange={(account) => onEdit({ account })}
      />
      {kind === "transfer" ? (
        <EntrySelect id={`${id}-destination`} label={t("ai.field.transferAccount")} value={values.transferAccount} options={accountNames} onChange={(transferAccount) => onEdit({ transferAccount })} />
      ) : null}
      <EntryField id={`${id}-date`} label={t("ai.field.date")}>
        <input id={`${id}-date`} type="date" value={values.date} onChange={(event) => onEdit({ date: event.target.value })} />
      </EntryField>
      {kind === "transfer" ? null : (
        <EntryField id={`${id}-party`} label={t("ai.field.counterparty")}>
          <input id={`${id}-party`} autoComplete="off" value={values.counterparty} onChange={(event) => onEdit({ counterparty: event.target.value })} />
        </EntryField>
      )}
      <EntryField id={`${id}-repeats`} label={t("capture.nextCycleLegend")}>
        <select id={`${id}-repeats`} value={repeats} onChange={(event) => onEdit({ repeats: event.target.value })}>
          <option value="current-cycle-only">{t("capture.currentCycleOnly")}</option>
          <option value="prompt-next-cycle">{t("capture.promptNextCycle")}</option>
          <option value="auto-record-next-cycle">{t("capture.autoRecordNextCycle")}</option>
        </select>
      </EntryField>
      {repeats === "current-cycle-only" ? null : (
        <EntryField id={`${id}-every`} label={t("repeat.howOften")}>
          <select id={`${id}-every`} value={every} onChange={(event) => onEdit({ repeatEvery: event.target.value })}>
            <RepeatEveryOptions />
          </select>
        </EntryField>
      )}
      {onApplyToForm ? (
        <button className="entry-editor-form text-action" type="button" onClick={onApplyToForm}>{t("ai.applyToForm")}</button>
      ) : null}
    </div>
  );
}

function EntryField({ id, label, children }: Readonly<{ id: string; label: string; children: React.ReactNode }>) {
  return (
    <div className="entry-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function EntrySelect({ id, label, value, options, onChange }: Readonly<{
  id: string;
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}>) {
  const { t } = useI18n();
  // A name that does not exist yet stays selectable, so opening the card never
  // changes what was said.
  const known = value === "" || options.includes(value);
  return (
    <EntryField id={id} label={label}>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {value === "" ? <option value="">{t("ai.choose")}</option> : null}
        {known ? null : <option value={value}>{value}</option>}
        <CategoryOptions categories={options} />
      </select>
    </EntryField>
  );
}

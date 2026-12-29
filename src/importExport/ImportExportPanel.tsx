import { useMemo, useState, type ChangeEvent, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { AccountStartOffer } from "../manualLedger/AccountStartOffer";
import type { EarlierStart } from "../manualLedger/accountStart";
import { createLocalAccount, type LocalAccount } from "../manualLedger/accounts";
import { createMultiTableExportWithProgress, serializeCleanCsv, serializeCleanJson } from "../manualLedger/export";
import type { ManualRecordKind } from "../manualLedger/kinds";
import { formatAmountString } from "../manualLedger/money";
import { kindLabel, recordTitle } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { StatementImport, type StatementImportProps } from "../statements/StatementImport";
import { backedUp, download, saveCopy } from "./backupFile";
import { readSheetFile } from "./sheetFile";
import { toImportedTransactionDraft } from "./recordDraft";
import { readImportFile, reviewImport, type ImportChoices, type ImportFile, type ImportItem } from "./review";
import type { NormalizedImportRow } from "./rowValidation";

export type ImportEntry = { importId: string; sourceId: string; row: NormalizedImportRow };

type ImportExportPanelProps = Readonly<{
  headingId?: string;
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  categories: string[];
  onAddAccount: (account: LocalAccount) => void;
  /** Writes the entries together, or none of them and says why. */
  onImport: (entries: ImportEntry[]) => { imported: string[]; reason: string | null };
  onUndoImport: StatementImportProps["onUndoImport"];
  onMoveStart: StatementImportProps["onMoveStart"];
  onDraft: (entry: ImportEntry) => boolean;
  onOpenLedger: () => void;
}>;

// Rows drawn before 再看 is needed; a file can hold 5,000 of them.
const PAGE_SIZE = 50;

export function ImportExportPanel(props: ImportExportPanelProps) {
  const { t } = useI18n();
  return (
    <article className="panel">
      <div className="panel-heading"><h2 id={props.headingId}>{t("import.panelTitle")}</h2></div>
      <ExportSection accounts={props.accounts} records={props.records} />
      <StatementImport {...props} />
      <ImportSection {...props} />
    </article>
  );
}

type ExportFormat = "csv" | "json" | "zip";

function ExportSection({ accounts, records }: Pick<ImportExportPanelProps, "accounts" | "records">) {
  const { t } = useI18n();
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const count = records.filter((record) => record.recordState === "active").length;

  const exportAs = async () => {
    const fileName = `mealledger-${localToday()}.${format}`;
    setMessage("");
    if (format === "csv") download(serializeCleanCsv(records), fileName, "text/csv;charset=utf-8");
    if (format === "json") download(serializeCleanJson(records), fileName, "application/json;charset=utf-8");
    if (format === "zip") {
      setProgress(0);
      try {
        const bundle = await createMultiTableExportWithProgress(accounts, records, setProgress);
        const bytes = new Uint8Array(bundle.zip.byteLength);
        bytes.set(bundle.zip);
        download(bytes.buffer, fileName, "application/zip");
      } finally {
        setProgress(null);
      }
    }
    backedUp();
    setMessage(t("export.done", { file: fileName }));
  };
  const share = async () => {
    const result = await saveCopy(records);
    if (result) setMessage(t(`backup.${result}`));
  };

  return (
    <section className="portability-section" aria-labelledby="ledger-export-heading">
      <h3 id="ledger-export-heading">{t("import.exportHeading")}</h3>
      <p className="panel-copy">{count > 0 ? t("export.scope", { count }) : t("export.nothing")}</p>
      <div className="export-actions">
        <select aria-label={t("import.exportFormat")} value={format} disabled={progress !== null} onChange={(event) => setFormat(event.target.value as ExportFormat)}>
          <option value="csv">{t("export.csv")}</option>
          <option value="zip">{t("export.zip")}</option>
          <option value="json">{t("export.json")}</option>
        </select>
        <button className="primary-action" type="button" disabled={progress !== null || count === 0} onClick={() => { exportAs().catch(() => setMessage(t("export.failed"))); }}>
          {progress === null ? t("export.action") : t("export.progress", { percent: progress })}
        </button>
        {"canShare" in navigator ? <button className="secondary-action" type="button" disabled={progress !== null || count === 0} onClick={() => { share().catch(() => setMessage(t("export.failed"))); }}>{t("backup.share")}</button> : null}
      </div>
      {message ? <p className="panel-copy" aria-live="polite">{message}</p> : null}
    </section>
  );
}

function newImportId(): string {
  return `import-row-${crypto.randomUUID()}`;
}

const NOT_MOVED: { starts: EarlierStart[]; message: string } = { starts: [], message: "" };

type Decision = "imported" | "same" | "draft";

/** What the file leaves open, each asked once for all of its rows. */
function ImportQuestions({ review, accounts, categories, choices, onChoose, onAddAccount }: Readonly<{
  review: ReturnType<typeof reviewImport>;
  choices: ImportChoices;
  onChoose: Dispatch<SetStateAction<ImportChoices>>;
}> & Pick<ImportExportPanelProps, "accounts" | "categories" | "onAddAccount">) {
  const { t } = useI18n();
  const createAccount = (name: string, currency: string) => {
    const account = createLocalAccount(name, currency, crypto.randomUUID());
    if (account) onAddAccount(account);
  };
  return (
    <>
      {review.unknownKinds > 0 ? (
        <div className="import-question">
          <span>{t("import.unknownKinds", { count: review.unknownKinds })}</span>
          <div className="import-answers">
            <button className="secondary-action" type="button" onClick={() => onChoose((current) => ({ ...current, kind: "expense" }))}>{t("import.allExpenses")}</button>
            <button className="secondary-action" type="button" onClick={() => onChoose((current) => ({ ...current, kind: "income" }))}>{t("import.allIncome")}</button>
          </div>
        </div>
      ) : null}
      {review.unknownAccounts > 0 && !choices.account ? (
        <label className="import-question">
          <span>{t("import.noAccountRows", { count: review.unknownAccounts })}</span>
          <select aria-label={t("import.accountForRows")} value="" onChange={(event) => onChoose((current) => ({ ...current, account: event.target.value }))}>
            <option value="" disabled>{t("import.selectAccount")}</option>
            {accounts.map(({ id, name }) => <option key={id}>{name}</option>)}
          </select>
        </label>
      ) : null}
      {review.missingAccounts.map(({ name, currency, count }) => (
        <div className="import-question" key={name}>
          <span>{t("import.missingAccount", { name, count })}</span>
          <button className="secondary-action" type="button" onClick={() => createAccount(name, currency)}>{t("import.createAccount", { name, currency })}</button>
        </div>
      ))}
      {review.unclearCategories.map(({ label, count, reason }) => (
        <label className="import-question" key={label}>
          <span>{t("import.unclearCategory", { label, count })}<small>{reason}</small></span>
          <select aria-label={t("import.categoryFor", { label })} value="" onChange={(event) => onChoose((current) => ({ ...current, categories: { ...current.categories, [label]: event.target.value } }))}>
            <option value="" disabled>{t("capture.selectCategory")}</option>
            {categories.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
      ))}
    </>
  );
}

function ImportSection({ accounts, records, categories, onAddAccount, onImport, onUndoImport, onMoveStart, onDraft, onOpenLedger }: ImportExportPanelProps) {
  const { t } = useI18n();
  const [file, setFile] = useState<ImportFile | null>(null);
  const [error, setError] = useState("");
  const [decisions, setDecisions] = useState<ReadonlyMap<number, Decision>>(new Map());
  const [choices, setChoices] = useState<ImportChoices>({});
  const [lastImport, setLastImport] = useState<string[]>([]);
  const [moved, setMoved] = useState(NOT_MOVED);
  const review = useMemo(
    () => file ? reviewImport(file, accounts, categories, choices) : null,
    [accounts, categories, choices, file],
  );
  const open = review?.items.filter((item) => !decisions.has(item.rowNumber)) ?? [];
  const group = (name: ImportItem["group"]) => open.filter((item) => item.group === name);
  const ready = group("ready");
  const duplicates = group("duplicate");
  const problems = group("problem");
  const lostLinks = open.filter((item) => item.lostRefundLink).length;

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const chosen = input.files?.[0];
    if (!chosen) return;
    const csv = await readSheetFile(new Uint8Array(await chosen.arrayBuffer()));
    // Fixing the file and choosing it again must count as a new choice.
    input.value = "";
    setDecisions(new Map());
    setChoices({});
    setLastImport([]);
    setError(csv.ok ? "" : t("import.rejected", { errors: csv.errors.slice(0, 3).join(" ") }));
    const sheets = csv.ok && csv.sheets.length > 0 ? `（${csv.sheets.join("、")}）` : "";
    setFile(csv.ok ? readImportFile(`${chosen.name}${sheets}`, newImportId(), csv, records) : null);
  };

  const decide = (items: ImportItem[], decision: Decision) => {
    setDecisions((current) => new Map([...current, ...items.map((item) => [item.rowNumber, decision] as const)]));
  };

  const importItems = (items: ImportItem[]) => {
    const result = onImport(items.map((item) => ({ importId: item.importId, sourceId: item.sourceId, row: item.normalized })));
    const imported = new Set(result.imported);
    decide(items.filter((item) => imported.has(item.importId)), "imported");
    setError(result.reason ?? (imported.size < items.length ? t("import.someFailed", { count: items.length - imported.size }) : ""));
    if (imported.size === 0) return;
    setLastImport([...imported]);
    setMoved(NOT_MOVED);
  };

  const undo = () => {
    onUndoImport(lastImport, moved.starts);
    const undone = new Set(lastImport);
    const rows = new Set(review?.items.filter((item) => undone.has(item.importId)).map((item) => item.rowNumber));
    setDecisions((current) => new Map([...current].filter(([row]) => !rows.has(row))));
    // A new id, so the same rows can go in again as new records.
    setFile((current) => current && { ...current, id: newImportId() });
    setLastImport([]);
  };

  const toDraft = (item: ImportItem) => {
    if (onDraft({ importId: item.importId, sourceId: item.sourceId, row: item.normalized })) decide([item], "draft");
  };

  const duplicateOf = (item: ImportItem): string => {
    const [first] = item.duplicates;
    if (first.candidateType === "transfer-fee") return t("import.feeOfRow", { row: (first.candidateRowNumber ?? 0) + (file?.skippedRows ?? 0) });
    if (first.candidateType === "batch-row") return t("import.sameAsRow", { row: (first.candidateRowNumber ?? 0) + (file?.skippedRows ?? 0) });
    const record = file?.recordsBefore.find((candidate) => candidate.id === first.candidateId);
    return t(first.candidateType === "edited-record" ? "import.olderCopyOf" : "import.sameAsRecord", { name: record ? recordTitle(record) : first.candidateId });
  };

  return (
    <section className="portability-section" aria-labelledby="csv-import-heading">
      <h3 id="csv-import-heading">{t("import.importCsvHeading")}</h3>
      <p className="panel-copy">{t("import.hint")}</p>
      <div className="file-picker">
        <input id="csv-import-file" className="file-picker-input" aria-label={t("import.csvFileAria")} accept=".csv,.xlsx,.tsv,.txt,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" type="file" onChange={(event) => { choose(event).catch(() => setError(t("import.unreadable"))); }} />
        <label className="secondary-action file-picker-button" htmlFor="csv-import-file">{t("import.chooseCsv")}</label>
        {file ? <span className="file-picker-name" aria-live="polite">{t("import.fileRead", { file: file.name, count: file.rows.length })}</span> : null}
      </div>
      {error ? <p className="quick-account-error" role="alert">{error}</p> : null}
      {lastImport.length > 0 ? (
        <output className="import-result">
          <span>{t("import.imported", { count: lastImport.length })} {moved.message}</span>
          <button className="quiet-action" type="button" onClick={undo}>{t("ai.undo")}</button>
          <button className="quiet-action" type="button" onClick={onOpenLedger}>{t("capture.openLedger")}</button>
        </output>
      ) : null}
      <AccountStartOffer
        importIds={lastImport}
        moved={moved.starts}
        accounts={accounts}
        records={records}
        onMoveStart={onMoveStart}
        onMoved={(start, message) => setMoved(({ starts }) => ({ starts: [...starts, start], message }))}
        onError={setError}
      />
      {file && file.unusedHeaders.length > 0 ? <p className="field-help">{t("import.unused", { fields: file.unusedHeaders.join("、") })}</p> : null}
      {review ? (
        <>
          <ImportQuestions review={review} accounts={accounts} categories={categories} choices={choices} onChoose={setChoices} onAddAccount={onAddAccount} />
          {lostLinks > 0 ? <p className="field-help">{t("import.lostRefundLinks", { count: lostLinks })}</p> : null}
          {ready.length > 0 ? (
            <button className="primary-action align-start" type="button" onClick={() => importItems(ready)}>{t("import.importAll", { count: ready.length })}</button>
          ) : null}
          <ImportRows skipped={file?.skippedRows} summary={t("import.readyRows", { count: ready.length })} items={ready} />
          <ImportRows
            open
            skipped={file?.skippedRows}
            summary={t("import.duplicateRows", { count: duplicates.length })}
            hint={t("import.duplicateHint")}
            items={duplicates}
            detail={duplicateOf}
            action={duplicates.length > 1 ? <button className="secondary-action" type="button" onClick={() => decide(duplicates, "same")}>{t("import.allSame", { count: duplicates.length })}</button> : null}
            actions={(item) => (
              <>
                <button className="quiet-action" type="button" onClick={() => decide([item], "same")}>{t("import.isSame")}</button>
                <button className="quiet-action" type="button" onClick={() => importItems([item])}>{t("import.importAnyway")}</button>
                <button className="quiet-action" type="button" onClick={() => toDraft(item)}>{t("import.toDraft")}</button>
              </>
            )}
          />
          <ImportRows
            open
            skipped={file?.skippedRows}
            summary={t("import.problemRows", { count: problems.length })}
            hint={t("import.problemHint")}
            items={problems}
            detail={(item) => item.errors.join(" ") || t("import.needsCategory")}
            actions={(item) => toImportedTransactionDraft(item.normalized, item.importId)
              ? <button className="quiet-action" type="button" onClick={() => toDraft(item)}>{t("import.toDraft")}</button>
              : null}
          />
          {open.length === 0 && lastImport.length === 0 ? <p className="panel-copy">{t("import.allDone")}</p> : null}
        </>
      ) : null}
    </section>
  );
}

function rowTitle(row: NormalizedImportRow, unknown: string): string {
  return row.item_name || row.merchant || row.source || row.reason || row.target_account || unknown;
}

function ImportRows({ summary, hint, action, items, detail, actions, open = false, skipped = 0 }: Readonly<{
  summary: string;
  hint?: string;
  action?: ReactNode;
  items: ImportItem[];
  detail?: (item: ImportItem) => string;
  actions?: (item: ImportItem) => ReactNode;
  open?: boolean;
  /** Lines above the names of the columns. */
  skipped?: number;
}>) {
  const { t } = useI18n();
  const [limit, setLimit] = useState(PAGE_SIZE);
  if (items.length === 0) return null;
  const today = localToday();
  return (
    <details className="import-rows" open={open}>
      <summary>{summary}</summary>
      {hint ? <p className="field-help">{hint}</p> : null}
      {action}
      <ul>
        {items.slice(0, limit).map((item) => {
          const { normalized: row } = item;
          const kind = row.kind ? kindLabel(row.kind as ManualRecordKind) : "";
          const day = row.date || row.period_start;
          const facts = [t("draft.rowNumber", { row: item.rowNumber + skipped }), day ? friendlyDate(day, today) : t("import.noDate"), row.account || t("import.noAccount"), row.category || kind].filter(Boolean);
          return (
            <li key={item.importId}>
              <div className="import-row-main">
                <strong>{rowTitle(row, kind || t("import.unknownKind"))}</strong>
                <span>{row.amount ? formatAmountString(row.amount, row.currency || "TWD") : t("import.noAmount")}</span>
              </div>
              <small>{facts.join(" · ")}</small>
              {detail ? <p>{detail(item)}</p> : null}
              {actions ? <div className="import-row-actions">{actions(item)}</div> : null}
            </li>
          );
        })}
      </ul>
      {items.length > limit ? <button className="quiet-action" type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)}>{t("import.showMore", { count: items.length - limit })}</button> : null}
    </details>
  );
}

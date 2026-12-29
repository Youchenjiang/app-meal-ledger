import { CategoryOptions } from "../manualLedger/CategoryOptions";
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { FALLBACK_EXPENSE_CATEGORY } from "../ai/localParse";
import { banksIn } from "../ai/banks";
import { captureHistory } from "../ai/captureDefaults";
import { friendlyDate, localToday } from "../appShell/dates";
import { MailStatements, type MailOrigin } from "../gmail/MailStatements";
import { appClientId, markMail, readGmailSettings, writeGmailSettings, type GmailSettings } from "../gmail/connections";
import { BudgetNote } from "../overview/BudgetNote";
import { useI18n } from "../i18n/react";
import type { ImportEntry } from "../importExport/ImportExportPanel";
import { AccountStartOffer, type MoveStart } from "../manualLedger/AccountStartOffer";
import type { EarlierStart } from "../manualLedger/accountStart";
import { accountsToOffer, createLocalAccount, type LocalAccount } from "../manualLedger/accounts";
import { formatAmountString } from "../manualLedger/money";
import { recordTitle } from "../manualLedger/recordDisplay";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { bankTitle } from "./bankNames";
import { choicesFor, importRowFor, namedAs, openingFor, otherAccounts, titleOf, withOther, type StatementChoice } from "./choices";
import type { StatementLine } from "./lines";
import { maskLayout } from "./maskLayout";
import { openStatement } from "./readPdf";
import { readStatement, type StatementReading } from "./readStatement";

export type StatementImportProps = Readonly<{
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  categories: string[];
  onAddAccount: (account: LocalAccount) => void;
  /** Writes the entries together, or none of them and says why. */
  onImport: (entries: ImportEntry[]) => { imported: string[]; reason: string | null };
  /** Takes the entries back, and gives accounts whose start was moved for them their old one. */
  onUndoImport: (importIds: string[], moved?: readonly EarlierStart[]) => void;
  onMoveStart: MoveStart;
  onOpenLedger: () => void;
  signInEmail?: string;
}>;

const MAX_BYTES = 20 * 1024 * 1024;

type Opened = { name: string; mail?: MailOrigin; lines: StatementLine[]; reading: StatementReading };
type Saved = { ids: string[]; message: string; moved?: EarlierStart[] };
type Locked = { name: string; bytes: Uint8Array; mail?: MailOrigin };

/** Opens a file with the password that was typed, or without one with the last that fitted. */
async function openWith(bytes: Uint8Array, password: string | undefined, last: string): Promise<Awaited<ReturnType<typeof openStatement>>> {
  const result = await openStatement(bytes, password);
  if (result.kind !== "password") return result;
  // Banks use the ID number with a capital letter, and phones start small.
  const capitals = password?.toUpperCase();
  if (capitals && capitals !== password) return openStatement(bytes, capitals);
  const again = !password && last ? await openStatement(bytes, last) : result;
  return again.kind === "password" ? result : again;
}

/**
 * Chooses a statement, opens it here on the device, and lists what it holds.
 * The file, its text, and its password live in this component only: nothing is
 * stored or sent, and what the user ticks goes into the ledger like any import.
 */
export function StatementImport({ accounts, records, categories, onAddAccount, onImport, onUndoImport, onMoveStart, onOpenLedger, signInEmail }: StatementImportProps) {
  const { t } = useI18n();
  const [locked, setLocked] = useState<Locked | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  // Several statements can be chosen at once; they are gone through one by one.
  const [waiting, setWaiting] = useState<File[]>([]);
  // The statements of one person are mostly locked with the same number. It is
  // tried on the next file, and gone when this page is left.
  const lastPassword = useRef("");
  const turn = useRef(0);
  // Until whoever runs the app has set it up at Google, nothing is said about mail.
  const clientId = appClientId();
  const [gmail, setGmail] = useState<GmailSettings>(readGmailSettings);
  const changeGmail = (change: (settings: GmailSettings) => GmailSettings) => setGmail((current) => {
    const next = change(current);
    writeGmailSettings(next);
    return next;
  });
  const markDone = (mail: MailOrigin | undefined, done: boolean) => {
    if (mail) changeGmail((current) => markMail(current, mail.email, mail.key, done));
  };

  const open = async (file: Locked, password?: string) => {
    const mine = turn.current += 1;
    setBusy(true);
    setError("");
    const result = await openWith(file.bytes, password, lastPassword.current);
    // Another file was chosen while this one was being read.
    if (mine !== turn.current) return;
    setBusy(false);
    if (password && result.kind === "lines") lastPassword.current = password.toUpperCase();
    if (result.kind === "password") {
      setLocked(file);
      setError(result.wrong ? t("statement.stillLocked") : "");
      return;
    }
    if (result.kind !== "lines") {
      // The file stays, so a lost connection is a matter of trying again.
      setLocked(result.kind === "reader-missing" && password ? file : null);
      setError(t(`statement.error.${result.kind}`));
      return;
    }
    setLocked(null);
    setOpened({ name: file.name, mail: file.mail, lines: result.lines, reading: readStatement(result.lines, localToday()) });
  };

  const startOver = () => {
    setLocked(null);
    setOpened(null);
    setSaved(null);
    setError("");
  };

  const openFirst = async ([file, ...rest]: File[]) => {
    startOver();
    setWaiting(rest);
    if (file.size > MAX_BYTES) {
      setError(t("statement.error.too-large"));
      return;
    }
    await open({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
  };

  const unreadable = () => {
    setBusy(false);
    setError(t("statement.error.broken"));
  };

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    // By name, which puts the months of one bank in order.
    const files = [...event.target.files ?? []].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    event.target.value = "";
    if (files.length === 0) return;
    openFirst(files).catch(unreadable);
  };

  const undo = () => {
    if (saved) {
      if (saved.moved) onUndoImport(saved.ids, saved.moved);
      else onUndoImport(saved.ids);
      markDone(opened?.mail, false);
    }
    setSaved(null);
  };

  return (
    <section className="portability-section statement-import" aria-labelledby="statement-heading">
      <h3 id="statement-heading">{t("statement.heading")}</h3>
      <p className="panel-copy">{t("statement.hint")}</p>
      <div className="file-picker">
        <input id="statement-file" className="file-picker-input" aria-label={t("statement.fileAria")} accept=".pdf,application/pdf" type="file" multiple disabled={busy} onChange={choose} />
        <label className="secondary-action file-picker-button" htmlFor="statement-file">{busy ? t("statement.reading") : t("statement.choose")}</label>
        {opened ? <span className="file-picker-name">{opened.name}</span> : null}
      </div>
      {waiting.length > 0 && !saved ? (
        <div className="import-result">
          <span>{t("statement.waiting", { count: waiting.length })}</span>
          <button className="quiet-action" type="button" disabled={busy} onClick={() => { openFirst(waiting).catch(unreadable); }}>{t("statement.skip")}</button>
        </div>
      ) : null}
      {clientId ? (
        // Out of sight while a statement is open, so its list and Google's leave to read are still there after it.
        <div hidden={Boolean(opened || locked)}>
          <MailStatements
            clientId={clientId}
            signInEmail={signInEmail}
            settings={gmail}
            onChange={changeGmail}
            onDone={(mail) => markDone(mail, true)}
            onOpen={(file) => {
              startOver();
              setWaiting([]);
              open(file).catch(unreadable);
            }}
          />
        </div>
      ) : null}
      {opened?.mail && !saved ? <button className="quiet-action" type="button" onClick={startOver}>{t("statement.backToMail")}</button> : null}
      {error && !locked ? <p className="quick-account-error" role="alert">{error}</p> : null}
      {locked ? <PasswordForm name={locked.name} error={error} busy={busy} onOpen={(password) => { open(locked, password).catch(unreadable); }} onCancel={() => { setLocked(null); setError(""); }} /> : null}
      {opened ? (
        <StatementReview
          key={opened.name + turn.current}
          opened={opened}
          accounts={accounts}
          records={records}
          categories={categories}
          onAddAccount={onAddAccount}
          onImport={onImport}
          onMoveStart={onMoveStart}
          onSaved={(next) => { setSaved(next); markDone(opened.mail, true); }}
          saved={saved}
          result={saved ? <SavedStatement message={saved.message} records={records} busy={busy} waiting={waiting.length} onNext={() => { openFirst(waiting).catch(unreadable); }} onBackToMail={opened.mail && startOver} onUndo={undo} onOpenLedger={onOpenLedger} /> : null}
        />
      ) : null}
    </section>
  );
}

/** What was saved, with the way back and the way on. */
function SavedStatement({ message, records, busy, waiting, onNext, onBackToMail, onUndo, onOpenLedger }: Readonly<{
  message: string;
  records: LocalLedgerRecord[];
  busy: boolean;
  /** How many more statements were chosen. */
  waiting: number;
  onNext: () => void;
  onBackToMail?: () => void;
  onUndo: () => void;
  onOpenLedger: () => void;
}>) {
  const { t } = useI18n();
  return (
    <output className="import-result">
      <span>{message}<BudgetNote records={records} /></span>
      {waiting > 0 ? <button className="primary-action" type="button" disabled={busy} onClick={onNext}>{t("statement.next", { count: waiting })}</button> : null}
      {onBackToMail ? <button className="primary-action" type="button" onClick={onBackToMail}>{t("statement.backToMail")}</button> : null}
      <button className="quiet-action" type="button" onClick={onUndo}>{t("ai.undo")}</button>
      <button className="quiet-action" type="button" onClick={onOpenLedger}>{t("capture.openLedger")}</button>
    </output>
  );
}

function PasswordForm({ name, error, busy, onOpen, onCancel }: Readonly<{ name: string; error: string; busy: boolean; onOpen: (password: string) => void; onCancel: () => void }>) {
  const { t } = useI18n();
  // Read from the box when it is needed, so the password is never in the state
  // of the app, and gone from the page once the file is open.
  const box = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const password = box.current?.value.trim() ?? "";
    if (!password) return;
    if (box.current) box.current.value = "";
    onOpen(password);
  };
  return (
    <form className="statement-password" autoComplete="off" onSubmit={submit}>
      <label htmlFor="statement-password">{t("statement.lockedFile", { file: name })}</label>
      <div>
        <input ref={box} id="statement-password" type="password" autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={busy} aria-describedby="statement-password-help" />
        <button className="primary-action" type="submit" disabled={busy}>{busy ? t("statement.reading") : t("statement.open")}</button>
      </div>
      {error ? <p className="quick-account-error" role="alert">{error}</p> : null}
      <p className="field-help" id="statement-password-help">{t("statement.lockedHelp")}</p>
      <button className="quiet-action" type="button" disabled={busy} onClick={onCancel}>{t("ai.cancel")}</button>
    </form>
  );
}

/** The account of the bank that the statement names, when there is exactly one. */
function likelyAccount(heading: string, accounts: readonly LocalAccount[]): { account: string; bank: string } {
  const banks = [...banksIn(heading.replace(/中華郵政|網路郵局/gu, "郵局"))];
  const same = accounts.filter((account) => [...banksIn(account.name.replace(/臺/gu, "台"))].some((bank) => banks.includes(bank)));
  return { account: same.length === 1 ? same[0].name : "", bank: banks.length === 1 ? bankTitle(banks[0]) : "" };
}

/** Which account the statement is of, or a new one named after its bank. */
function AccountQuestion({ account, bank, accounts, onChoose, onAddAccount }: Readonly<{
  account: LocalAccount | undefined;
  bank: string;
  accounts: LocalAccount[];
  onChoose: (name: string) => void;
  onAddAccount: (account: LocalAccount) => void;
}>) {
  const { t } = useI18n();
  const [newName, setNewName] = useState("");
  const createAccount = (name: string) => {
    const created = createLocalAccount(name.trim(), "TWD", crypto.randomUUID());
    if (!created || accounts.some((other) => other.name === created.name)) return;
    onAddAccount(created);
    onChoose(created.name);
  };
  const creating = bank ? <button className="secondary-action" type="button" onClick={() => createAccount(bank)}>{t("statement.createAccount", { name: bank })}</button> : (
    <span className="statement-new-account">
      <input type="text" aria-label={t("statement.newAccountName")} placeholder={t("statement.newAccountName")} value={newName} onChange={(event) => setNewName(event.target.value)} />
      <button className="secondary-action" type="button" disabled={!newName.trim()} onClick={() => createAccount(newName)}>{t("statement.addAccount")}</button>
    </span>
  );
  return (
    <div className="import-question">
      <label htmlFor="statement-account">{t("statement.account")}</label>
      <select id="statement-account" value={account?.name ?? ""} onChange={(event) => onChoose(event.target.value)}>
        <option value="" disabled>{t("ai.choose")}</option>
        {accountsToOffer(accounts, ...(account ? [account.name] : [])).map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
      </select>
      {account ? null : creating}
    </div>
  );
}

/** How far the reading can be trusted, and what it left out. */
function ReadingNotes({ reading: { check, unread, foreign } }: Readonly<{ reading: StatementReading }>) {
  const { t } = useI18n();
  return (
    <>
      <p className={`statement-check ${check}`}>{t(`statement.check.${check}`)}</p>
      {unread > 0 ? <p className="quick-account-error">{t("statement.unread", { count: unread })}</p> : null}
      {foreign > 0 ? <p className="field-help">{t("statement.foreign", { count: foreign })}</p> : null}
    </>
  );
}

/** Rows that need nothing from the user, folded away. */
function FoldedRows({ title, hint, rows, open = false }: Readonly<{ title: string; hint: string; rows: ReactNode[]; open?: boolean }>) {
  if (rows.length === 0) return null;
  return (
    <details className="import-rows" open={open || undefined}>
      <summary>{title}</summary>
      <p className="field-help">{hint}</p>
      <ul className="statement-rows">{rows}</ul>
    </details>
  );
}

/** What was paid with one wallet: the statement does not say where. */
function WalletRows({ wallet, category, categories, rows, onCategory }: Readonly<{
  wallet: string;
  category: string;
  categories: string[];
  rows: ReactNode[];
  onCategory: (category: string) => void;
}>) {
  const { t } = useI18n();
  return (
    <section className="statement-wallet" aria-label={wallet}>
      <header>
        <h4>{t("statement.walletRows", { name: wallet, count: rows.length })}</h4>
        <select aria-label={t("statement.walletCategory", { name: wallet })} value={category} onChange={(event) => onCategory(event.target.value)}>
          <option value="">{t("statement.walletCategoryNone")}</option>
          <CategoryOptions categories={categories} />
        </select>
      </header>
      <p className="field-help">{t("statement.walletHint")}</p>
      <ul className="statement-rows">{rows}</ul>
    </section>
  );
}

/** Whether a row is of the same shop, with nothing better than 其他 known for it. */
function followsShop(row: StatementChoice, chosen: StatementChoice): boolean {
  if (chosen.wallet || !chosen.entry.party || row.entry.party !== chosen.entry.party) return false;
  return row.kind === chosen.kind && (!row.category || row.category === FALLBACK_EXPENSE_CATEGORY);
}

function StatementReview({ opened, accounts, records, categories, onAddAccount, onImport, onMoveStart, onSaved, saved, result }: Readonly<{
  opened: Opened;
  accounts: LocalAccount[];
  records: LocalLedgerRecord[];
  categories: string[];
  onAddAccount: (account: LocalAccount) => void;
  onImport: StatementImportProps["onImport"];
  onMoveStart: StatementImportProps["onMoveStart"];
  onSaved: (saved: Saved) => void;
  saved: Saved | null;
  /** What was just saved, shown where the save button is, so it is seen on a long list too. */
  result: ReactNode;
}>) {
  const { t } = useI18n();
  const { reading } = opened;
  const likely = useMemo(() => likelyAccount(reading.heading, accountsToOffer(accounts)), [reading.heading, accounts]);
  const [chosenAccount, setChosenAccount] = useState("");
  const [picked, setPicked] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [corrected, setCorrected] = useState<ReadonlyMap<number, string>>(new Map());
  // What the user says each wallet payment was for, and a category for all of a wallet's.
  const [names, setNames] = useState<ReadonlyMap<number, string>>(new Map());
  const [walletCategories, setWalletCategories] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState("");
  const account = accounts.find(({ name }) => name === (chosenAccount || likely.account));
  const history = useMemo(() => captureHistory(records), [records]);
  const read = useMemo(() => choicesFor({
    entries: reading.entries, records, accounts, account: account ?? { name: "", currency: "TWD" }, categories, history, today: localToday(),
  }), [reading.entries, records, accounts, account, categories, history]);
  // Which of the user's own accounts a row moved money to or from, where they said so.
  const [others, setOthers] = useState<ReadonlyMap<number, string>>(new Map());
  const choices = useMemo(() => read.map((choice) => {
    const said = others.get(choice.entry.id);
    return said === undefined || said === account?.name ? choice : withOther(choice, said);
  }), [read, others, account]);

  const isPicked = (choice: StatementChoice) => choice.kind !== null
    && (picked.get(choice.entry.id) ?? (choice.entry.purpose === "purchase" && !choice.recorded));
  const namedFor = (choice: StatementChoice) => namedAs(names.get(choice.entry.id) ?? "", { categories, history, today: localToday() });
  const categoryOf = (choice: StatementChoice) => corrected.get(choice.entry.id)
    ?? ((choice.wallet && (namedFor(choice).category || walletCategories.get(choice.wallet))) || choice.category);
  /** The other rows of the same shop follow, as long as nothing better than 其他 is known for them. */
  const correct = (choice: StatementChoice, category: string) => setCorrected((current) => {
    const followers = choices.filter((other) => !current.has(other.entry.id) && followsShop(other, choice));
    return new Map([...current, ...[choice, ...followers].map(({ entry }) => [entry.id, category] as const)]);
  });
  const currency = account?.currency ?? "TWD";
  const chosen = choices.filter(isPicked);
  const purchases = choices.filter(({ entry, recorded }) => entry.purpose === "purchase" && !recorded);
  const shops = purchases.filter(({ wallet }) => !wallet);
  const wallets = [...new Set(purchases.map(({ wallet }) => wallet).filter(Boolean))];
  const recorded = choices.filter((choice) => choice.recorded);
  const rest = choices.filter(({ entry, recorded: record }) => entry.purpose !== "purchase" && !record);
  const spent = chosen.filter(({ kind }) => kind === "expense").reduce((sum, { entry }) => sum + Number(entry.amount), 0);
  const total = formatAmountString(Number(spent.toFixed(2)).toString(), currency);

  const save = () => {
    if (!account) return;
    const batch = crypto.randomUUID();
    const rows = chosen.flatMap((choice): ImportEntry[] => {
      const row = importRowFor(choice, categoryOf(choice), account, choice.wallet ? namedFor(choice) : undefined);
      return row ? [{ importId: `statement-${batch}-${choice.entry.id}`, sourceId: "", row }] : [];
    });
    const { imported, reason } = onImport(rows);
    setError(reason ?? (imported.length < chosen.length ? t("import.someFailed", { count: chosen.length - imported.length }) : ""));
    if (imported.length > 0) {
      onSaved({ ids: imported, message: t("ai.savedCount", { count: imported.length }) });
      setPicked(new Map());
    }
  };

  // Asked only after the save, when the ledger holds what the statement does.
  const opening = saved && account ? openingFor(reading, account, records) : null;
  const addOpening = () => {
    if (!saved || !account || !opening || !reading.closing) return;
    const { imported, reason } = onImport([{ importId: `statement-${crypto.randomUUID()}`, sourceId: "", row: opening }]);
    setError(reason ?? "");
    if (imported.length > 0) onSaved({ ...saved, ids: [...saved.ids, ...imported], message: t("statement.balanceFits", { name: account.name, balance: formatAmountString(String(reading.closing.balance), account.currency) }) });
  };

  if (reading.entries.length === 0) {
    return (
      <>
        <p className="quick-account-error" role="alert">{t(reading.foreign > 0 ? "statement.onlyForeign" : "statement.nothingFound")}</p>
        <LayoutToShare lines={opened.lines} open />
      </>
    );
  }

  const row = (choice: StatementChoice) => (
    <StatementRow
      key={choice.entry.id}
      choice={choice}
      currency={currency}
      picked={isPicked(choice)}
      category={categoryOf(choice)}
      categories={choice.entry.purpose === "withdrawal" ? [] : categories}
      accounts={account ? otherAccounts(accounts, account).map(({ name }) => name) : []}
      name={choice.wallet && !choice.recorded && choice.kind === "expense" ? names.get(choice.entry.id) ?? "" : null}
      onName={(value) => setNames((current) => new Map(current).set(choice.entry.id, value))}
      onPick={(value) => setPicked((current) => new Map(current).set(choice.entry.id, value))}
      onCategory={(value) => correct(choice, value)}
      onMove={(value) => setOthers((current) => new Map(current).set(choice.entry.id, value))}
    />
  );

  return (
    <>
      <ReadingNotes reading={reading} />
      <AccountQuestion account={account} bank={likely.bank} accounts={accounts} onChoose={setChosenAccount} onAddAccount={onAddAccount} />
      {purchases.length === 0 ? <p className="panel-copy">{t("statement.noPurchases")}</p> : null}
      {shops.length > 0 ? <ul className="statement-rows" aria-label={t("statement.purchases")}>{shops.map(row)}</ul> : null}
      {wallets.map((wallet) => (
        <WalletRows
          key={wallet}
          wallet={wallet}
          category={walletCategories.get(wallet) ?? ""}
          categories={categories}
          rows={purchases.filter((choice) => choice.wallet === wallet).map(row)}
          onCategory={(category) => setWalletCategories((current) => new Map(current).set(wallet, category))}
        />
      ))}
      <FoldedRows title={t("statement.recorded", { count: recorded.length })} hint={t("statement.recordedHint")} rows={recorded.map(row)} />
      <FoldedRows title={t("statement.others", { count: rest.length })} hint={t("statement.othersHint")} rows={rest.map(row)} open={purchases.length === 0} />
      {error ? <p className="quick-account-error" role="alert">{error}</p> : null}
      <div className="statement-save">
        {result}
        {opening && reading.closing ? (
          <div className="statement-opening">
            <p>{t("statement.openingHint", { day: friendlyDate(reading.closing.date, localToday()), balance: formatAmountString(String(reading.closing.balance), currency), missing: formatAmountString(opening.amount ?? "0", currency) })}</p>
            <button className="secondary-action" type="button" onClick={addOpening}>{t("statement.addOpening")}</button>
          </div>
        ) : null}
        {saved ? (
          <AccountStartOffer
            importIds={saved.ids}
            moved={saved.moved ?? []}
            accounts={accounts}
            records={records}
            onMoveStart={onMoveStart}
            onMoved={(start, message) => onSaved({ ...saved, moved: [...saved.moved ?? [], start], message })}
            onError={setError}
          />
        ) : null}
        {account ? null : <p className="field-help">{t("statement.accountFirst")}</p>}
        {result && chosen.length === 0 ? null : (
          <button className="primary-action" type="button" disabled={!account || chosen.length === 0} onClick={save}>
            {spent > 0 ? t("statement.saveTotal", { count: chosen.length, total }) : t("statement.save", { count: chosen.length })}
          </button>
        )}
      </div>
      <LayoutToShare lines={opened.lines} />
    </>
  );
}

// Marks an account in the list of categories.
const MOVE = "\u2192";

/** What the statement says beside the name, and what became of the row. */
function RowFacts({ choice: { entry, recorded, kind, other }, said }: Readonly<{ choice: StatementChoice; said: string }>) {
  const { t } = useI18n();
  return (
    <>
      {said ? <small>{said}</small> : null}
      {recorded ? <small className="statement-same">{t("statement.sameAs", { name: recordTitle(recorded), day: friendlyDate(recorded.localDate, localToday()), account: recorded.accountName })}</small> : null}
      {kind === "transfer" ? <small>{t(entry.direction === "out" ? "statement.toOwn" : "statement.fromOwn", { name: other })}</small> : null}
      {kind === null ? <small>{t("statement.cashMissing")}</small> : null}
    </>
  );
}

/** What a row was for: a category, or one of the user's own accounts. */
function RowCategory({ choice: { entry, other }, called, category, categories, accounts, onCategory, onMove }: Readonly<{
  choice: StatementChoice;
  /** What the row is called by those who cannot see it. */
  called: string;
  category: string;
  categories: string[];
  accounts: string[];
  onCategory: (category: string) => void;
  /** The user's own account the money went to or came from, or empty for somebody else's. */
  onMove: (account: string) => void;
}>) {
  const { t } = useI18n();
  const movable = entry.purpose !== "purchase" || Boolean(other);
  return (
    <select
      aria-label={t("statement.categoryFor", { name: called })}
      value={other ? `${MOVE}${other}` : category}
      onChange={({ target: { value } }) => {
        onMove(value.startsWith(MOVE) ? value.slice(MOVE.length) : "");
        if (!value.startsWith(MOVE)) onCategory(value);
      }}
    >
      <option value="" disabled>{t("capture.selectCategory")}</option>
      <CategoryOptions categories={categories} />
      {movable && accounts.length > 0 ? (
        <optgroup label={t("statement.ownAccounts")}>
          {accounts.map((name) => <option key={name} value={`${MOVE}${name}`}>{t(entry.direction === "out" ? "statement.moveTo" : "statement.moveFrom", { name })}</option>)}
        </optgroup>
      ) : null}
    </select>
  );
}

function StatementRow({ choice, currency, picked, category, categories, accounts, name, onName, onPick, onCategory, onMove }: Readonly<{
  choice: StatementChoice;
  currency: string;
  picked: boolean;
  category: string;
  categories: string[];
  accounts: string[];
  /** What the user says it was for. Null on a row whose shop or party is known. */
  name: string | null;
  onName: (name: string) => void;
  onPick: (picked: boolean) => void;
  onCategory: (category: string) => void;
  onMove: (account: string) => void;
}>) {
  const { t } = useI18n();
  const { entry, kind } = choice;
  const day = friendlyDate(entry.date, localToday());
  const title = name === null ? titleOf(entry) || t("ai.untitledEntry") : day;
  const facts = [name === null ? day : "", name === null && entry.party ? entry.summary : "", entry.detail].filter(Boolean).join(" · ");
  const amount = formatAmountString(entry.amount, currency);
  return (
    <li className={[picked ? "picked" : "", name === null ? "" : "unnamed"].filter(Boolean).join(" ")}>
      <label>
        <input type="checkbox" checked={picked} disabled={!kind} aria-describedby={`statement-amount-${entry.id}`} onChange={(event) => onPick(event.target.checked)} />
        <span className="statement-row-main">
          <strong>{title}</strong>
          <RowFacts choice={choice} said={facts} />
        </span>
      </label>
      <span className="statement-row-amount" id={`statement-amount-${entry.id}`}>{entry.direction === "in" ? `+${amount}` : amount}</span>
      {name === null ? null : <input type="text" autoComplete="off" disabled={!picked} aria-label={t("statement.whatForRow", { day, amount })} placeholder={t("statement.whatFor")} value={name} onChange={(event) => onName(event.target.value)} />}
      {picked ? <RowCategory choice={choice} called={name === null ? title : `${day} ${amount}`} category={category} categories={categories} accounts={accounts} onCategory={onCategory} onMove={onMove} /> : null}
    </li>
  );
}

/** Lets the user pass on a layout that was read wrong, with its contents covered. */
function LayoutToShare({ lines, open = false }: Readonly<{ lines: StatementLine[]; open?: boolean }>) {
  const { t } = useI18n();
  const [shown, setShown] = useState(open);
  const [copied, setCopied] = useState<boolean | null>(null);
  const text = useMemo(() => shown ? maskLayout(lines) : "", [lines, shown]);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false));
  return (
    <details className="import-rows" open={shown} onToggle={(event) => setShown(event.currentTarget.open)}>
      <summary>{t("statement.layoutTitle")}</summary>
      <p className="field-help">{t("statement.layoutHint")}</p>
      <section className="statement-layout" aria-label={t("statement.layoutTitle")} tabIndex={0}>
        {text.split("\n").map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}
      </section>
      <button className="secondary-action" type="button" onClick={() => { void copy(); }}>{t("statement.layoutCopy")}</button>
      {copied === null ? null : <output className="field-help">{t(copied ? "statement.layoutCopied" : "statement.layoutCopyFailed")}</output>}
    </details>
  );
}

import { useRef, useState } from "react";
import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { bankTitle } from "../statements/bankNames";
import { withMailbox, withoutMailbox, type GmailSettings } from "./connections";
import { AccessError, askToRead, giveBack, type Pass } from "./google";
import { addressOf, fetchStatement, findStatements, MailError, type MailStatement } from "./mailbox";

export type MailOrigin = { email: string; key: string };

type MailStatementsProps = Readonly<{
  clientId: string;
  /** The mailbox someone signed in to Google with, or "". */
  signInEmail?: string;
  settings: GmailSettings;
  onChange: (change: (settings: GmailSettings) => GmailSettings) => void;
  /** Hands over one attachment, to be opened like a file the user chose. */
  onOpen: (file: { name: string; bytes: Uint8Array; mail: MailOrigin }) => void;
  onDone: (mail: MailOrigin) => void;
}>;

/**
 * What a statement is called in the list. A bank can send several kinds, and
 * their subjects tell them apart better than file names do; the running number
 * behind some of them says nothing. Files of one mail share its subject.
 */
function nameOf(statement: MailStatement, all: readonly MailStatement[]): string {
  const title = statement.subject.trim().replace(/[(（]\s*no\b[^()（）]*[)）]$/iu, "").trim();
  return title && all.filter(({ mailId }) => mailId === statement.mailId).length === 1 ? title : statement.file;
}

/** Lists the bank statements that wait in the user's own mailboxes. */
export function MailStatements({ clientId, signInEmail = "", settings, onChange, onOpen, onDone }: MailStatementsProps) {
  const { t } = useI18n();
  const passes = useRef(new Map<string, Pass>());
  const [found, setFound] = useState<ReadonlyMap<string, MailStatement[]>>(new Map());
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    setProblem("");
    try {
      await work();
    } catch (error) {
      if (error instanceof AccessError) setProblem(error.problem === "closed" ? "" : t(`gmail.access.${error.problem}`));
      else setProblem(t(`gmail.mail.${error instanceof MailError ? error.problem : "other"}`));
    } finally {
      setBusy("");
    }
  };

  /** The pass of a mailbox while it lasts, and a new one after. */
  const passFor = async (email: string): Promise<string> => {
    const held = passes.current.get(email);
    if (held && held.until > Date.now()) return held.token;
    const pass = await askToRead(clientId, email);
    // Google's window lets the user pick another mailbox than the one meant.
    const chosen = await addressOf(pass.token);
    passes.current.set(chosen, pass);
    if (chosen !== email) throw new AccessError("other");
    return pass.token;
  };

  const look = async (email: string, token: string) => {
    const statements = await findStatements(token);
    setFound((current) => new Map(current).set(email, statements));
  };

  // Signing in never gave leave to read mail, so Google asks for it here.
  const connect = (hint?: string) => run("connect", async () => {
    const pass = await askToRead(clientId, hint);
    const email = await addressOf(pass.token);
    passes.current.set(email, pass);
    onChange((current) => withMailbox(current, email));
    await look(email, pass.token);
  });

  const check = (email: string) => run(email, async () => look(email, await passFor(email)));

  const open = (email: string, statement: MailStatement) => run(statement.key, async () => {
    onOpen({ name: statement.file, bytes: await fetchStatement(await passFor(email), statement), mail: { email, key: statement.key } });
  });

  const disconnect = (email: string) => run(email, async () => {
    const back = await giveBack(await passFor(email));
    passes.current.delete(email);
    onChange((current) => withoutMailbox(current, email));
    setFound((current) => new Map([...current].filter(([box]) => box !== email)));
    if (!back) setProblem(t("gmail.stillAllowed", { email }));
  });

  const own = settings.mailboxes.some((box) => box.email.toLowerCase() === signInEmail.toLowerCase()) ? "" : signInEmail;

  return (
    <section className="mail-statements" aria-labelledby="gmail-heading">
      <h4 id="gmail-heading">{t("gmail.heading")}</h4>
      {settings.mailboxes.map(({ email, done }) => {
        const all = found.get(email) ?? [];
        const waiting = found.get(email)?.filter(({ key }) => !done.includes(key));
        return (
          <div className="mail-box" key={email}>
            <header>
              <strong>{email}</strong>
              <button className="secondary-action" type="button" disabled={Boolean(busy)} onClick={() => { void check(email); }}>{t(busy === email ? "gmail.looking" : "gmail.look")}</button>
            </header>
            {waiting?.length === 0 ? <p className="field-help">{t("gmail.nothingNew")}</p> : null}
            {waiting && waiting.length > 0 ? (
              <ul>
                {waiting.map((statement) => (
                  <li key={statement.key}>
                    <span>
                      <strong>{bankTitle(statement.bank)}</strong>
                      <small>{[friendlyDate(statement.date, localToday()), nameOf(statement, all)].join(" · ")}</small>
                    </span>
                    <button className="secondary-action" type="button" disabled={Boolean(busy)} aria-label={t("gmail.openOne", { file: nameOf(statement, all) })} onClick={() => { void open(email, statement); }}>{t(busy === statement.key ? "statement.reading" : "statement.open")}</button>
                    <button className="quiet-action" type="button" aria-label={t("gmail.skipOne", { file: nameOf(statement, all) })} onClick={() => onDone({ email, key: statement.key })}>{t("gmail.skip")}</button>
                  </li>
                ))}
              </ul>
            ) : null}
            <button className="quiet-action" type="button" disabled={Boolean(busy)} aria-label={t("gmail.disconnectOne", { email })} onClick={() => { void disconnect(email); }}>{t("gmail.disconnect")}</button>
          </div>
        );
      })}
      {problem ? <p className="quick-account-error" role="alert">{problem}</p> : null}
      {own ? <button className="secondary-action" type="button" disabled={Boolean(busy)} onClick={() => { void connect(own); }}>{t("gmail.connectOwn", { email: own })}</button> : null}
      <button className={own ? "quiet-action" : "secondary-action"} type="button" disabled={Boolean(busy)} onClick={() => { void connect(); }}>{t(own || settings.mailboxes.length > 0 ? "gmail.connectAnother" : "gmail.connect")}</button>
      <p className="field-help">{t("gmail.hint")}</p>
    </section>
  );
}

import { banksIn } from "../ai/bankText";

// Finds bank statements in one mailbox. Only the sender, the subject, the date,
// and the names of the attachments are fetched; never the text of a mail.

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const SINCE_DAYS = 120;
const MOST_MAILS = 50;
const SEARCH = `has:attachment filename:pdf newer_than:${SINCE_DAYS}d {subject:對帳單 subject:帳單 subject:月結單}`;
// A mail can nest its parts; three levels cover a forwarded or signed one.
const PART = "filename,mimeType,body(attachmentId,size)";
const FIELDS = `id,internalDate,payload(headers,${PART},parts(${PART},parts(${PART},parts(${PART}))))`;

type Part = { filename?: string; mimeType?: string; body?: { attachmentId?: string; size?: number }; parts?: Part[] };
type Mail = { id: string; internalDate?: string; payload?: Part & { headers?: Array<{ name: string; value: string }> } };

export type MailStatement = {
  /** Tells one attachment of one mail from all others, also next time. Google's own id for an attachment changes. */
  key: string;
  mailId: string; attachmentId: string; file: string; subject: string; bank: string; date: string;
};

/** "expired" asks for a new tap; "refused" means that Google does not let this app in. */
export class MailError extends Error {
  constructor(readonly problem: "expired" | "refused" | "offline" | "other") {
    super(problem);
    this.name = "MailError";
  }
}

async function get<T>(token: string, path: string, query: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}/${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", referrerPolicy: "no-referrer" });
  } catch {
    throw new MailError("offline");
  }
  if (response.status === 401) throw new MailError("expired");
  if (response.status === 403) throw new MailError("refused");
  if (!response.ok) throw new MailError("other");
  return await response.json() as T;
}

export async function addressOf(token: string): Promise<string> {
  const { emailAddress } = await get<{ emailAddress?: string }>(token, "profile", { fields: "emailAddress" });
  if (!emailAddress) throw new MailError("other");
  return emailAddress;
}

function attachments(part: Part | undefined): Part[] {
  if (!part) return [];
  const own = part.body?.attachmentId && /\.pdf$/iu.test(part.filename ?? "") ? [part] : [];
  return [...own, ...(part.parts ?? []).flatMap(attachments)];
}

function statementsIn({ id, internalDate, payload }: Mail): MailStatement[] {
  const header = (name: string) => payload?.headers?.find((candidate) => candidate.name.toLowerCase() === name)?.value ?? "";
  const subject = header("subject");
  // Shops and phone companies send bills too. Only a bank that names itself counts.
  const [bank] = banksIn(`${header("from")} ${subject}`.normalize("NFKC").replace(/臺/gu, "台"));
  if (!bank) return [];
  const received = new Date(Number(internalDate));
  const date = `${received.getFullYear()}-${String(received.getMonth() + 1).padStart(2, "0")}-${String(received.getDate()).padStart(2, "0")}`;
  return attachments(payload).map(({ filename, body }, index) => ({ key: index === 0 ? id : `${id}#${index}`, mailId: id, attachmentId: body?.attachmentId ?? "", file: filename ?? "", subject, bank, date }));
}

/** The statements of the last months, newest first. */
export async function findStatements(token: string): Promise<MailStatement[]> {
  const { messages = [] } = await get<{ messages?: Array<{ id: string }> }>(token, "messages", { q: SEARCH, maxResults: String(MOST_MAILS), fields: "messages(id)" });
  const mails = await Promise.all(messages.map(({ id }) => get<Mail>(token, `messages/${encodeURIComponent(id)}`, { format: "full", fields: FIELDS })));
  return mails.flatMap(statementsIn).sort((a, b) => b.date.localeCompare(a.date));
}

export async function fetchStatement(token: string, { mailId, attachmentId }: MailStatement): Promise<Uint8Array> {
  const { data = "" } = await get<{ data?: string }>(token, `messages/${encodeURIComponent(mailId)}/attachments/${encodeURIComponent(attachmentId)}`, { fields: "data" });
  const letters = atob(data.replace(/-/gu, "+").replace(/_/gu, "/"));
  return Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
}

// Which mailboxes are connected, and which of their mails were dealt with. This
// stays on the device; no pass, subject, sender, or file is written down.

export type Mailbox = { email: string; done: string[] };
export type GmailSettings = { clientId: string; mailboxes: Mailbox[] };

const KEY = "mealledger.gmail";
const MOST_DONE = 300;
const NOTHING: GmailSettings = { clientId: "", mailboxes: [] };

/** Google's name for the app. It is public; the "secret" beside it must not be used here. */
export function isClientId(value: string): boolean {
  return /^[\w-]+\.apps\.googleusercontent\.com$/u.test(value);
}

export function readGmailSettings(): GmailSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<GmailSettings> | null;
    if (!stored || typeof stored.clientId !== "string" || !isClientId(stored.clientId) || !Array.isArray(stored.mailboxes)) return NOTHING;
    const mailboxes = stored.mailboxes.filter((box) => typeof box?.email === "string" && Array.isArray(box.done));
    return { clientId: stored.clientId, mailboxes: mailboxes.map(({ email, done }) => ({ email, done: done.filter((id) => typeof id === "string") })) };
  } catch {
    return NOTHING;
  }
}

export function writeGmailSettings(settings: GmailSettings): void {
  try {
    if (!settings.clientId) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Without storage the mailboxes have to be connected again next time.
  }
}

export function withMailbox(settings: GmailSettings, email: string): GmailSettings {
  return settings.mailboxes.some((box) => box.email === email) ? settings : { ...settings, mailboxes: [...settings.mailboxes, { email, done: [] }] };
}

export function withoutMailbox(settings: GmailSettings, email: string): GmailSettings {
  return { ...settings, mailboxes: settings.mailboxes.filter((box) => box.email !== email) };
}

/** Marks a mail as dealt with, or as open again after an undo. */
export function markMail(settings: GmailSettings, email: string, key: string, done: boolean): GmailSettings {
  return {
    ...settings,
    mailboxes: settings.mailboxes.map((box) => box.email === email
      ? { ...box, done: [...box.done.filter((id) => id !== key), ...(done ? [key] : [])].slice(-MOST_DONE) }
      : box),
  };
}

// Asks Google for leave to read one mailbox, from this browser.
//
// Google's own script opens the window and hands back a pass that lasts about
// an hour. There is no server, no secret, and no lasting key: the pass is kept
// in memory only, and is gone when the app is closed. The script is loaded when
// the user first asks for a mailbox, not before.

/** Reading is the least Gmail offers that can open an attachment. */
export const READ_MAIL = "https://www.googleapis.com/auth/gmail.readonly";
const SCRIPT = "https://accounts.google.com/gsi/client";

type TokenResponse = { access_token?: string; expires_in?: number | string; scope?: string; error?: string };
type TokenClient = { requestAccessToken: () => void };
type GoogleAccounts = {
  oauth2: {
    initTokenClient: (config: {
      client_id: string; scope: string; prompt: string; login_hint?: string; include_granted_scopes: boolean;
      callback: (response: TokenResponse) => void; error_callback: (error: { type?: string }) => void;
    }) => TokenClient;
    revoke: (token: string, done: (result: { successful?: boolean }) => void) => void;
  };
};

export type Pass = { token: string; until: number };
export type AccessProblem = "script" | "popup" | "closed" | "denied" | "no-mail" | "other";

export class AccessError extends Error {
  constructor(readonly problem: AccessProblem) {
    super(problem);
    this.name = "AccessError";
  }
}

const accounts = () => (window as { google?: { accounts?: GoogleAccounts } }).google?.accounts;
let loading: Promise<void> | null = null;

export function loadGoogle(): Promise<void> {
  if (accounts()?.oauth2) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new AccessError("script"));
    };
    document.head.append(script);
  });
  return loading;
}

const PROBLEMS: Record<string, AccessProblem> = { popup_failed_to_open: "popup", popup_closed: "closed", access_denied: "denied" };

/** Has to follow a tap, or the browser blocks Google's window. */
export async function askToRead(clientId: string, email?: string): Promise<Pass> {
  await loadGoogle();
  const google = accounts();
  if (!google) throw new AccessError("script");
  return new Promise<Pass>((resolve, reject) => {
    google.oauth2.initTokenClient({
      client_id: clientId,
      scope: READ_MAIL,
      // A mailbox that was connected before is not asked about again.
      prompt: email ? "" : "select_account",
      ...(email ? { login_hint: email } : {}),
      include_granted_scopes: false,
      callback: ({ access_token: token, expires_in: seconds, scope, error }) => {
        if (error || !token) reject(new AccessError(PROBLEMS[error ?? ""] ?? "other"));
        // The user can leave the box for the mail unticked in Google's window.
        else if (!(scope ?? "").split(" ").includes(READ_MAIL)) reject(new AccessError("no-mail"));
        else resolve({ token, until: Date.now() + (Number(seconds) || 0) * 1000 - 60_000 });
      },
      error_callback: ({ type }) => reject(new AccessError(PROBLEMS[type ?? ""] ?? "other")),
    }).requestAccessToken();
  });
}

/** Takes the leave back at Google, for this mailbox as a whole. */
export function giveBack(token: string): Promise<boolean> {
  return new Promise((resolve) => {
    const google = accounts();
    if (!google) resolve(false);
    else google.oauth2.revoke(token, ({ successful }) => resolve(Boolean(successful)));
  });
}

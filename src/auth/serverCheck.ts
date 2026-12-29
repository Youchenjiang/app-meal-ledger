// Signing in with Google or Facebook leaves this page for the server's own
// address. When that server is paused, gone, or out of reach, the browser shows
// an error page nobody can act on, so it is asked first, from here.

const PATIENCE = 8_000;

/** Whether the server for signing in and backup answers right now. */
export async function serverAnswers(): Promise<boolean> {
  const url = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim();
  if (!url) return true;
  const health = new URL("/auth/v1/health", url).href;
  const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? "");
  const ask = (init: RequestInit) => fetch(health, { ...init, cache: "no-store", signal: AbortSignal.timeout(PATIENCE) });
  try {
    return (await ask({ headers: { apikey: key } })).status < 500;
  } catch {
    // A browser also fails a request whose answer it may not show. Asking
    // without wanting to see the answer tells that apart from no server at all.
    return ask({ mode: "no-cors" }).then(() => true, () => false);
  }
}

/** A request that never got an answer, in the words of any browser or of supabase-js. */
export function isUnanswered(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AuthRetryableFetchError" || /failed to fetch|load failed|networkerror|network request failed/iu.test(error.message);
}

/** Lets the app open without a network. Only a built app has the files to store. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    // Without it the app still works, it only needs a network to open.
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

/**
 * Asks the browser not to clear this app's data when the device runs low on
 * space (ADR 0002): until the user signs in, the ledger exists nowhere else.
 */
export async function keepStorage(): Promise<void> {
  try {
    if (await navigator.storage?.persisted?.()) return;
    await navigator.storage?.persist?.();
  } catch {
    // A browser that cannot promise it keeps the data the way it did before.
  }
}

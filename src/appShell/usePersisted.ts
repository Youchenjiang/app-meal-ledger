import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { COMPACT_SUFFIX } from "./listStorage";

/** What stands in storage under a key, however it was written, to tell whether it changed. */
function written(key: string): string {
  return `${window.localStorage.getItem(key) ?? ""}\n${window.localStorage.getItem(key + COMPACT_SUFFIX) ?? ""}`;
}

/**
 * Keeps a part of the ledger in storage. Each part is written when it changes,
 * not on every change of another one, and the warning goes once the device takes
 * it again.
 *
 * The app can be open twice, as a tab and from the home screen. Each window
 * holds the whole list, so one that never looked again would write its older
 * list over what the other one just saved. It therefore takes over what another
 * window wrote, when that happens and whenever it is looked at again.
 */
export function usePersisted<T>(key: string, value: T, write: (key: string, value: T) => void, setUnsaved: Dispatch<SetStateAction<readonly string[]>>, read: () => T, setValue: Dispatch<SetStateAction<T>>): void {
  const known = useRef<string | null>(null);
  // What came out of storage does not have to go back in.
  const taken = useRef<{ value: T } | null>(null);

  useEffect(() => {
    if (taken.current && taken.current.value === value) return;
    taken.current = null;
    let saved = true;
    try {
      write(key, value);
      known.current = written(key);
    } catch {
      saved = false;
    }
    setUnsaved((current) => {
      if (current.includes(key) !== saved) return current;
      return saved ? current.filter((name) => name !== key) : [...current, key];
    });
  }, [key, setUnsaved, value, write]);

  useEffect(() => {
    const look = () => {
      try {
        const now = written(key);
        if (known.current === null || now === known.current) return;
        known.current = now;
        const next = read();
        taken.current = { value: next };
        setValue(next);
      } catch {
        // Storage that cannot be read leaves the window as it is.
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === key + COMPACT_SUFFIX) look();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") look();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, read, setValue]);
}

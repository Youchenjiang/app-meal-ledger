import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { CloudReader } from "./contracts";
import { missingFromDevice, readCloudBackup } from "./restore";

type Workspace = { accounts: LocalAccount[]; records: LocalLedgerRecord[] };

export type CloudRestoreState =
  | { step: "idle" | "working" | "failed" }
  /** The cloud has this many entries that this device lacks. */
  | { step: "found"; count: number }
  | { step: "done"; added: number };

const LOOKED = "mealledger.cloud-looked";

export type CloudRestore = { state: CloudRestoreState; restore: () => void };

/**
 * Brings back what the cloud has and this device lacks. A ledger with no
 * entries yet is a new phone, so there it starts by itself. One that already
 * has some looks once per account and only says what the cloud holds, since
 * nobody wants entries they did not expect mixed into theirs.
 */
export function useCloudRestore({ reader, userId, accounts, records, removedIds, onRestored }: Workspace & {
  /** Null while there is no cloud account to read from. */
  reader: CloudReader | null;
  userId: string;
  /** Entries deleted here for good that the cloud may still have. */
  removedIds: string[];
  onRestored: (missing: Workspace) => void;
}): CloudRestore {
  const [state, setState] = useState<CloudRestoreState>({ step: "idle" });
  const latest = useRef({ accounts, records, removedIds, userId, onRestored });
  useEffect(() => { latest.current = { accounts, records, removedIds, userId, onRestored }; });
  const busy = useRef(false);
  const startedFor = useRef("");

  const restore = useCallback(() => {
    if (!reader || busy.current) return;
    busy.current = true;
    setState({ step: "working" });
    readCloudBackup(reader).then((backup) => {
      // Signing out or switching accounts meanwhile makes the answer someone else's.
      if (latest.current.userId !== userId) return setState({ step: "idle" });
      if (!backup) return setState({ step: "failed" });
      const missing = missingFromDevice(backup, latest.current, userId, latest.current.removedIds);
      latest.current.onRestored(missing);
      return setState({ step: "done", added: missing.records.length });
    }).catch(() => setState({ step: "failed" })).finally(() => { busy.current = false; });
  }, [reader, userId]);

  const look = useCallback(() => {
    if (!reader || busy.current) return;
    busy.current = true;
    readCloudBackup(reader).then((backup) => {
      if (!backup || latest.current.userId !== userId) return;
      window.localStorage.setItem(LOOKED, userId);
      const count = missingFromDevice(backup, latest.current, userId, latest.current.removedIds).records.length;
      if (count > 0) setState({ step: "found", count });
    }).catch(() => undefined).finally(() => { busy.current = false; });
  }, [reader, userId]);

  const isEmpty = records.length === 0;
  useEffect(() => {
    if (!reader || startedFor.current === userId) return;
    if (!isEmpty && window.localStorage.getItem(LOOKED) === userId) return;
    startedFor.current = userId;
    if (isEmpty) restore();
    else look();
  }, [isEmpty, look, reader, restore, userId]);

  return { state, restore };
}

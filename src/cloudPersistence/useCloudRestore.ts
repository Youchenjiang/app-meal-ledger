import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalAccount } from "../manualLedger/accounts";
import type { LocalLedgerRecord } from "../manualLedger/records";
import type { CloudReader } from "./contracts";
import { missingFromDevice, readCloudBackup } from "./restore";

type Workspace = { accounts: LocalAccount[]; records: LocalLedgerRecord[] };

export type CloudRestoreState =
  | { step: "idle" | "working" | "failed" }
  | { step: "done"; added: number };

export type CloudRestore = { state: CloudRestoreState; restore: () => void };

/**
 * Brings back what the cloud has and this device lacks. A ledger with no
 * entries yet is a new phone, so there it starts by itself.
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

  const isEmpty = records.length === 0;
  useEffect(() => {
    if (!reader || !isEmpty || startedFor.current === userId) return;
    startedFor.current = userId;
    restore();
  }, [isEmpty, reader, restore, userId]);

  return { state, restore };
}

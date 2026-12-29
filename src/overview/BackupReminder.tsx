import { useState } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n/react";
import { askLater, entriesToBackUp, saveCopy } from "../importExport/backupFile";
import type { LocalLedgerRecord } from "../manualLedger/records";

/** Now and then, offers a copy of the entries that exist on this device only. */
export function BackupReminder({ records }: Readonly<{ records: LocalLedgerRecord[] }>) {
  const { t } = useI18n();
  const [count, setCount] = useState(() => entriesToBackUp(records));
  const [done, setDone] = useState("");
  if (count === 0 && !done) return null;
  const save = async () => {
    const result = await saveCopy(records);
    if (!result) return;
    setCount(0);
    setDone(t(`backup.${result}`));
  };
  const close = () => {
    if (!done) askLater();
    setCount(0);
    setDone("");
  };
  return (
    <output className="import-result backup-reminder">
      <span>{done || t("backup.reminder", { count })}</span>
      {done ? null : <button className="secondary-action" type="button" onClick={() => { void save(); }}>{t("backup.save")}</button>}
      <button className="icon-button" type="button" aria-label={t(done ? "common.close" : "backup.later")} onClick={close}><X size={18} aria-hidden="true" /></button>
    </output>
  );
}

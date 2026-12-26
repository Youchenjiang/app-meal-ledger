import { CloudDownload } from "lucide-react";
import { useI18n } from "../i18n/react";
import type { CloudRestore, CloudRestoreState } from "./useCloudRestore";

function resultKey(state: CloudRestoreState) {
  if (state.step === "failed") return "restore.failed" as const;
  if (state.step !== "done") return null;
  return state.added > 0 ? "restore.added" as const : "restore.nothing" as const;
}

export function RestoreFromCloud({ state, restore }: Readonly<CloudRestore>) {
  const { t } = useI18n();
  const working = state.step === "working";
  const result = resultKey(state);
  return (
    <section className="cloud-restore" aria-label={t("restore.title")}>
      <strong>{t("restore.title")}</strong>
      <p className="field-help">{t("restore.help")}</p>
      <button className="secondary-action" type="button" disabled={working} onClick={restore}>
        <CloudDownload size={18} aria-hidden="true" />
        {working ? t("restore.working") : t("restore.start")}
      </button>
      <output aria-live="polite">{result ? t(result, { count: state.step === "done" ? state.added : 0 }) : null}</output>
    </section>
  );
}

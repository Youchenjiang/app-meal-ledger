import { CloudDownload } from "lucide-react";
import { useI18n } from "../i18n/react";
import type { CloudRestore, CloudRestoreState } from "./useCloudRestore";

function resultOf(state: CloudRestoreState): { key: string; count: number } | null {
  if (state.step === "failed") return { key: "restore.failed", count: 0 };
  if (state.step === "found") return { key: "restore.found", count: state.count };
  if (state.step !== "done") return null;
  return { key: state.added > 0 ? "restore.added" : "restore.nothing", count: state.added };
}

export function RestoreFromCloud({ state, restore }: Readonly<CloudRestore>) {
  const { t } = useI18n();
  const working = state.step === "working";
  const result = resultOf(state);
  return (
    <section className="cloud-restore" aria-label={t("restore.title")}>
      <strong>{t("restore.title")}</strong>
      <p className="field-help">{t("restore.help")}</p>
      <button className="secondary-action" type="button" disabled={working} onClick={restore}>
        <CloudDownload size={18} aria-hidden="true" />
        {working ? t("restore.working") : t("restore.start")}
      </button>
      <output aria-live="polite">{result ? t(result.key, { count: result.count }) : null}</output>
    </section>
  );
}

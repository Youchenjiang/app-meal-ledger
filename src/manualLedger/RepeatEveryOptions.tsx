import { repeatEveries } from "../appShell/drafts";
import { useI18n } from "../i18n/react";

/** How often an entry can come back. */
export function RepeatEveryOptions() {
  const { t } = useI18n();
  return repeatEveries.map((every) => <option key={every} value={every}>{t(`repeat.every.${every}`)}</option>);
}

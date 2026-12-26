import { useI18n } from "../i18n/react";

/** How often an entry can come back. */
export function RepeatEveryOptions() {
  const { t } = useI18n();
  return (
    <>
      <option value="month">{t("repeat.every.month")}</option>
      <option value="week">{t("repeat.every.week")}</option>
      <option value="year">{t("repeat.every.year")}</option>
    </>
  );
}

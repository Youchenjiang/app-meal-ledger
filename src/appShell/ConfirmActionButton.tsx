import { useState } from "react";
import { useI18n } from "../i18n/react";

/** A destructive action that asks once, in place, before it happens. */
export function ConfirmActionButton({ label, message, onConfirm }: Readonly<{
  label: string;
  message: string;
  onConfirm: () => void;
}>) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return <button className="text-action danger-action" type="button" onClick={() => setConfirming(true)}>{label}</button>;
  }

  return (
    <div className="confirm-action" aria-label={message}>
      <span>{message}</span>
      <button className="text-action danger-action" type="button" onClick={() => { onConfirm(); setConfirming(false); }}>{t("common.confirm")}</button>
      <button className="text-action" type="button" onClick={() => setConfirming(false)}>{t("common.cancel")}</button>
    </div>
  );
}

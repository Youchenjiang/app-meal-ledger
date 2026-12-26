import { useState, type FormEvent } from "react";
import { useI18n } from "../i18n/react";
import type { LocalAccount } from "./accounts";
import type { AccountPatch } from "./accountEdits";

export const ACCOUNT_TYPES = [
  { value: "cash", labelKey: "field.accountTypeCash" },
  { value: "bank", labelKey: "field.accountTypeBank" },
  { value: "card", labelKey: "field.accountTypeCard" },
  { value: "wallet", labelKey: "field.accountTypeWallet" },
  { value: "other", labelKey: "field.accountTypeOther" },
] as const;

/** The currency is not offered: the amounts already entered are in it. */
export function AccountEditor({ account, entryCount, unused, onSave, onRemove, onCancel }: Readonly<{
  account: LocalAccount;
  entryCount: number;
  unused: boolean;
  /** Returns why the change cannot be saved, or null once it is. */
  onSave: (patch: AccountPatch) => string | null;
  onRemove: () => void;
  onCancel: () => void;
}>) {
  const { t } = useI18n();
  const [name, setName] = useState(account.name);
  const [accountType, setAccountType] = useState(account.accountType || "cash");
  const [closed, setClosed] = useState(Boolean(account.closedAt));
  const [problem, setProblem] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(onSave({
      name: name.trim().replace(/\s+/gu, " "),
      accountType,
      closedAt: closed ? account.closedAt ?? new Date().toISOString() : undefined,
    }));
  };

  return (
    <form className="account-editor" noValidate onSubmit={submit}>
      <div className="form-field">
        <label htmlFor="account-editor-name"><span>{t("field.accountName")}</span></label>
        <input id="account-editor-name" type="text" autoComplete="off" value={name} onChange={(event) => { setName(event.target.value); setProblem(null); }} />
      </div>
      <div className="form-field">
        <label htmlFor="account-editor-type"><span>{t("field.accountType")}</span></label>
        <select id="account-editor-type" value={accountType} onChange={(event) => setAccountType(event.target.value)}>
          {ACCOUNT_TYPES.map((type) => <option key={type.value} value={type.value}>{t(type.labelKey)}</option>)}
        </select>
      </div>
      {unused ? null : (
        <label className="checkbox-row">
          <input type="checkbox" checked={closed} onChange={(event) => setClosed(event.target.checked)} />
          <span>{t("settings.accountClosed")}</span>
        </label>
      )}
      {problem ? <p className="form-error" role="alert">{problem}</p> : null}
      <p className="field-help">{unused ? t("settings.accountUnused") : t("settings.accountInUse", { count: entryCount })}</p>
      <div className="record-dialog-actions">
        <button className="primary-action" type="submit">{t("settings.categorySave")}</button>
        <button className="quiet-action" type="button" onClick={onCancel}>{t("settings.categoryCancel")}</button>
        {unused ? <button className="danger-action" type="button" onClick={onRemove}>{t("settings.accountRemove")}</button> : null}
      </div>
    </form>
  );
}

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { useI18n } from "../i18n/react";
import type { LocalAccount } from "../manualLedger/accounts";
import { formatAmountString } from "../manualLedger/money";
import { Purchases, type InstalledApp, type PurchaseSettings as Chosen, type PurchaseStatus } from "./bridge";
import type { PurchasesView } from "./usePurchases";

/** Fires when the user comes back from the phone's own settings. */
function useStatus() {
  const [status, setStatus] = useState<PurchaseStatus | null>(null);
  const load = useCallback(() => { Purchases.status().then(setStatus).catch(() => undefined); }, []);
  useEffect(() => {
    load();
    const listening = Purchases.addListener("changed", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      document.removeEventListener("visibilitychange", load);
      listening.then((listener) => listener.remove()).catch(() => undefined);
    };
  }, [load]);
  return [status, setStatus] as const;
}

export function PurchaseSettings({ view, accounts }: Readonly<{ view: PurchasesView; accounts: readonly LocalAccount[] }>) {
  const { t } = useI18n();
  const [status, setStatus] = useStatus();
  if (!status) return null;
  const { settings } = status;
  const save = (next: Partial<Chosen>) => { Purchases.configure(next).then(setStatus).catch(() => undefined); };

  const turnSms = async (on: boolean) => {
    if (on) {
      await Purchases.askForNotifications();
      await Purchases.askForSms();
    }
    setStatus(await Purchases.configure({ smsOn: on }));
  };

  return (
    <section className="settings-section purchase-settings" aria-labelledby="purchase-settings-heading">
      <h2 id="purchase-settings-heading">{t("purchases.settingsTitle")}</h2>
      <p>{t("purchases.privacy")}</p>

      <label className="purchase-switch">
        <input type="checkbox" checked={settings.smsOn} onChange={(event) => { turnSms(event.target.checked).catch(() => undefined); }} />
        <span>{t("purchases.smsOn")}</span>
      </label>
      {settings.smsOn && !status.smsAllowed ? (
        <Blocked text={t("purchases.smsBlocked")} action={t("purchases.openSettings")} onOpen={() => { Purchases.openAppSettings().catch(() => undefined); }} />
      ) : null}
      {(settings.smsOn || settings.appsOn) && !status.notificationsAllowed ? (
        <Blocked text={t("purchases.notificationsBlocked")} action={t("purchases.openSettings")} onOpen={() => { Purchases.openAppSettings().catch(() => undefined); }} />
      ) : null}
      {settings.smsOn ? <Senders senders={settings.senders} onChange={(senders) => save({ senders })} /> : null}

      <label>
        <span>{t("purchases.account")}</span>
        <select value={view.accountId} onChange={(event) => view.setAccountId(event.target.value)}>
          <option value="">{t(accounts.length > 0 ? "purchases.chooseAccount" : "purchases.noAccount")}</option>
          {accounts.filter((account) => !account.closedAt && account.currency === "TWD").map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
      </label>

      <label>
        <span>{t("purchases.remindAt")}</span>
        <input type="time" value={settings.remindAt} onChange={(event) => save({ remindAt: event.target.value })} />
      </label>

      <TryText />

      <details className="purchase-apps">
        <summary>{t("purchases.appsTitle")}</summary>
        <p>{t("purchases.appsHint")}</p>
        <label className="purchase-switch">
          <input type="checkbox" checked={settings.appsOn} onChange={(event) => save({ appsOn: event.target.checked })} />
          <span>{t("purchases.appsOn")}</span>
        </label>
        {settings.appsOn && !status.appsAllowed ? (
          <Blocked text={t("purchases.appsBlocked")} action={t("purchases.openAccess")} onOpen={() => { Purchases.openNotificationAccess().catch(() => undefined); }} />
        ) : null}
        {settings.appsOn ? <AppPicker chosen={settings.apps} onChange={(apps) => save({ apps })} /> : null}
      </details>

      <NotReadList status={status} />
    </section>
  );
}

function Blocked({ text, action, onOpen }: Readonly<{ text: string; action: string; onOpen: () => void }>) {
  return (
    <div className="import-question" role="alert">
      <span>{text}</span>
      <button className="secondary-action" type="button" onClick={onOpen}>{action}</button>
    </div>
  );
}

function Senders({ senders, onChange }: Readonly<{ senders: readonly string[]; onChange: (senders: string[]) => void }>) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sender = value.trim();
    if (!sender) return;
    if (!senders.includes(sender)) onChange([...senders, sender]);
    setValue("");
  };
  return (
    <div className="purchase-senders">
      <form className="purchase-row" onSubmit={add}>
        <label>
          <span>{t("purchases.sender")}</span>
          <input value={value} placeholder={t("purchases.senderExample")} onChange={(event) => setValue(event.target.value)} />
        </label>
        <button className="secondary-action" type="submit" disabled={!value.trim()}>{t("purchases.add")}</button>
      </form>
      <small>{t("purchases.senderHint")}</small>
      <ul>
        {senders.map((sender) => (
          <li className="purchase-row" key={sender}>
            <span className="purchase-about">{sender}</span>
            <button className="icon-button" type="button" aria-label={t("purchases.removeSender", { sender })} onClick={() => onChange(senders.filter((item) => item !== sender))}><X size={18} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AppPicker({ chosen, onChange }: Readonly<{ chosen: readonly string[]; onChange: (apps: string[]) => void }>) {
  const [apps, setApps] = useState<InstalledApp[]>([]);
  useEffect(() => {
    Purchases.apps().then((found) => setApps(found.apps.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant")))).catch(() => undefined);
  }, []);
  // The chosen ones first, so what is being read is seen at a glance.
  const sorted = [...apps.filter(({ id }) => chosen.includes(id)), ...apps.filter(({ id }) => !chosen.includes(id))];
  return (
    <ul className="purchase-app-list">
      {sorted.map(({ id, name }) => (
        <li key={id}>
          <label className="purchase-switch">
            <input type="checkbox" checked={chosen.includes(id)} onChange={(event) => onChange(event.target.checked ? [...chosen, id] : chosen.filter((item) => item !== id))} />
            <span>{name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Shows what a message would become, without spending money to find out. */
function TryText() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const read = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { kind, purchases } = await Purchases.tryText({ text, show: true });
    // Whatever it was, it does not stay on the screen or anywhere else.
    if (kind === "code") setText("");
    const [first] = purchases ?? [];
    setResult(first
      ? t("purchases.tryRead", { amount: first.amount ? formatAmountString(first.amount, "TWD") : first.foreign, shop: first.shop || t("purchases.noShop") })
      : t(`purchases.try.${kind}`));
  };
  return (
    <form className="purchase-try" onSubmit={(event) => { read(event).catch(() => setResult(t("purchases.try.unknown"))); }}>
      <label>
        <span>{t("purchases.tryTitle")}</span>
        <textarea rows={3} value={text} placeholder={t("purchases.tryExample")} onChange={(event) => { setText(event.target.value); setResult(""); }} />
      </label>
      <div className="purchase-row">
        <button className="secondary-action" type="submit" disabled={!text.trim()}>{t("purchases.try")}</button>
        <button className="quiet-action" type="button" onClick={() => { setText(t("purchases.trySample")); setResult(""); }}>{t("purchases.useSample")}</button>
      </div>
      {result ? <output className="import-result"><span>{result}</span></output> : null}
    </form>
  );
}

function NotReadList({ status: { notRead, codes } }: Readonly<{ status: PurchaseStatus }>) {
  const { t, locale } = useI18n();
  if (notRead.length === 0 && codes === 0) return null;
  const when = new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return (
    <details>
      <summary>{t("purchases.notRead", { count: notRead.length + codes })}</summary>
      <ul>
        {codes > 0 ? <li>{t("purchases.codes", { count: codes })}</li> : null}
        {notRead.map(({ at, why }) => <li key={at}>{when.format(at)} · {t(`purchases.why.${why}`)}</li>)}
      </ul>
    </details>
  );
}

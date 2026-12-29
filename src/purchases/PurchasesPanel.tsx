import { useState, type FormEvent } from "react";
import { friendlyDate, localToday } from "../appShell/dates";
import { useI18n } from "../i18n/react";
import { formatAmountString } from "../manualLedger/money";
import { recordMerchant, recordTitle } from "../manualLedger/recordDisplay";
import { purchaseIdOf } from "./takeOver";
import type { PurchasesView } from "./usePurchases";

/** One line to fill in: what it is about, a field, and a button. */
function FillRow({ about, label, action, numeric = false, onSave, onSkip, skip }: Readonly<{
  about: string;
  label: string;
  action: string;
  numeric?: boolean;
  onSave: (value: string) => void;
  onSkip?: () => void;
  skip?: string;
}>) {
  const [value, setValue] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const said = value.trim();
    if (said && (!numeric || Number(said) > 0)) onSave(said);
  };
  return (
    <li>
      <form className="purchase-row" onSubmit={submit}>
        <span className="purchase-about">{about}</span>
        <input aria-label={`${label}: ${about}`} placeholder={label} inputMode={numeric ? "decimal" : "text"} enterKeyHint="done" value={value} onChange={(event) => setValue(event.target.value)} />
        <button className="secondary-action" type="submit" disabled={!value.trim()}>{action}</button>
        {onSkip ? <button className="quiet-action" type="button" onClick={onSkip}>{skip}</button> : null}
      </form>
    </li>
  );
}

function ChoiceRow({ about, onChoose }: Readonly<{ about: string; onChoose: (same: boolean) => void }>) {
  const { t } = useI18n();
  return (
    <li className="purchase-row">
      <span className="purchase-about">{about}</span>
      <button className="secondary-action" type="button" onClick={() => onChoose(true)}>{t("purchases.same")}</button>
      <button className="secondary-action" type="button" onClick={() => onChoose(false)}>{t("purchases.different")}</button>
    </li>
  );
}

/** On the overview of the Android app: what the messages brought and what they left open. */
export function PurchasesPanel({ view, onSetUp }: Readonly<{ view: PurchasesView; onSetUp: () => void }>) {
  const { t } = useI18n();
  const today = localToday();
  const { waiting, unsure, alike, priceless, homeless } = view;
  if (waiting.length + unsure.length + alike.length + priceless.length + homeless === 0) return null;
  const money = (amount: string, foreign: string) => amount ? formatAmountString(amount, "TWD") : foreign;

  return (
    <section className="purchases-panel" aria-labelledby="purchases-heading">
      <h2 id="purchases-heading">{t("purchases.title", { count: waiting.length + unsure.length + alike.length + priceless.length })}</h2>
      {homeless > 0 ? (
        <p className="purchase-row">
          <span className="purchase-about">{t("purchases.homeless", { count: homeless })}</span>
          <button className="secondary-action" type="button" onClick={onSetUp}>{t("purchases.setUp")}</button>
        </p>
      ) : null}
      <ul>
        {unsure.map((item) => (
          <ChoiceRow key={item.id} about={t("purchases.unsure", { amount: money(item.amount, item.foreign) })} onChoose={(same) => view.decide(item.id, same)} />
        ))}
        {alike.map(({ purchase, record }) => (
          <ChoiceRow key={purchase.id}
            about={t("purchases.alike", { amount: money(purchase.amount, purchase.foreign), entry: recordTitle(record), day: friendlyDate(record.localDate, today) })}
            onChoose={(same) => view.decideAlike(purchase.id, same)} />
        ))}
        {priceless.map((item) => (
          <FillRow key={item.id} numeric about={[item.foreign, item.shop, friendlyDate(item.date, today)].filter(Boolean).join(" · ")}
            label={t("purchases.localPrice")} action={t("purchases.save")} onSave={(amount) => view.price(item.id, amount)}
            onSkip={() => view.decideAlike(item.id, true)} skip={t("purchases.drop")} />
        ))}
        {waiting.map((record) => (
          <FillRow key={record.id} about={[formatAmountString(record.amount, record.currency), recordMerchant(record), friendlyDate(record.localDate, today)].filter(Boolean).join(" · ")}
            label={t("purchases.what")} action={t("purchases.save")} onSave={(itemName) => view.name(record, itemName)}
            onSkip={() => view.leave(purchaseIdOf(record.id) ?? "")} skip={t("purchases.leave")} />
        ))}
      </ul>
    </section>
  );
}

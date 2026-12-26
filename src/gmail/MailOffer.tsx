import { useState } from "react";
import type { LinkedIdentity } from "../auth/authActions";
import { useI18n } from "../i18n/react";
import { appClientId, readGmailSettings } from "./connections";

const ANSWERED = "mealledger.gmail-offer";

/** The address someone signs in to Google with, or "". */
export function googleAddress(identities: readonly LinkedIdentity[]): string {
  return identities.find(({ provider }) => provider === "google")?.identity_data?.email ?? "";
}

/**
 * Tells someone signed in with Google, once, that the bank statements in that
 * mailbox can be found. Signing in never asked for the mail: that stays a
 * question of its own, put by Google when they go and look.
 */
export function MailOffer({ email, onLook }: Readonly<{ email: string; onLook: () => void }>) {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => window.localStorage.getItem(ANSWERED) === null && readGmailSettings().mailboxes.length === 0);
  if (!open || !email || !appClientId()) return null;
  const answer = () => {
    window.localStorage.setItem(ANSWERED, "1");
    setOpen(false);
  };
  return (
    <section className="mail-offer" aria-label={t("gmail.heading")}>
      <p>{t("gmail.offer", { email })}</p>
      <div>
        <button className="secondary-action" type="button" onClick={() => { answer(); onLook(); }}>{t("gmail.offerLook")}</button>
        <button className="quiet-action" type="button" onClick={answer}>{t("gmail.offerNo")}</button>
      </div>
    </section>
  );
}

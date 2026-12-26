import { useI18n } from "../i18n/react";

const SECTIONS = ["device", "statements", "gmail", "voice", "ai", "cloud", "yours"] as const;

/**
 * Says where everything someone writes down goes. It has an address of its own
 * and needs no sign-in, so it can be read before the app is used at all.
 */
export function PrivacyPage() {
  const { t } = useI18n();
  const contact = String(import.meta.env.VITE_CONTACT_EMAIL ?? "").trim();
  return (
    <main className="privacy-page">
      <a href="/">{t("privacy.back")}</a>
      <h1>{t("privacy.title")}</h1>
      <p>{t("privacy.intro")}</p>
      {SECTIONS.map((name) => (
        <section key={name}>
          <h2>{t(`privacy.${name}Title`)}</h2>
          <p>{t(`privacy.${name}`)}</p>
        </section>
      ))}
      {contact ? <p>{t("privacy.contact")} <a href={`mailto:${contact}`}>{contact}</a></p> : null}
    </main>
  );
}

import { useContext } from "react";
import { useI18n } from "../i18n/react";
import { splitUsual, UsualCategories } from "./usualCategories";

/** The options of a category list, with the ones used most on top. */
export function CategoryOptions({ categories }: Readonly<{ categories: readonly string[] }>) {
  const { t } = useI18n();
  const parts = splitUsual(categories, useContext(UsualCategories));
  const options = (names: readonly string[]) => names.map((name) => <option key={name} value={name}>{name}</option>);
  if (!parts) return <>{options(categories)}</>;
  return (
    <>
      <optgroup label={t("capture.usualCategories")}>{options(parts.usual)}</optgroup>
      <optgroup label={t("capture.otherCategories")}>{options(parts.rest)}</optgroup>
    </>
  );
}

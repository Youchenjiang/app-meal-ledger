import { t } from "../i18n";

// Labels old sheets use that say something, but not where the money went. The
// reasons resolve through t() at call time so they follow the selected locale.
const unclearLabels: Readonly<Record<string, string>> = {
  特殊: "import.aliasMoreSpecific",
  "0": "import.aliasUnresolved",
  "?": "import.aliasUnresolved",
  AI: "import.aliasAi",
  登山: "import.aliasActivity",
  浪費: "import.aliasTag",
};

/** Why a category label needs a decision, or null when it can stand as it is. */
export function unclearCategoryReason(label: string): string | null {
  const key = unclearLabels[label.trim()];
  return key ? t(key) : null;
}

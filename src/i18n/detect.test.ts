import { afterEach, expect, test, vi } from "vitest";
import { detectBrowserLocale } from "./index";

afterEach(() => vi.restoreAllMocks());

test.each([
  [["zh-TW", "en-US"], "Europe/Paris", "zh-TW"],
  // A phone kept in English by someone who reads Chinese too.
  [["en-US", "zh-TW"], "Europe/Paris", "zh-TW"],
  [["en-US"], "Asia/Taipei", "zh-TW"],
  [["en-US", "fr"], "Europe/Paris", "en-US"],
])("starts %j in %s as %s", (languages, timeZone, locale) => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);
  expect(detectBrowserLocale()).toBe(locale);
});

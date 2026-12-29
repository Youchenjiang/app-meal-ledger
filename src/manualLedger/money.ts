const zeroDecimalCurrencies = new Set(["TWD", "JPY"]);

export function currencyPrecision(currency: string): number {
  return zeroDecimalCurrencies.has(currency.trim().toUpperCase()) ? 0 : 2;
}

export function parseMinorUnits(value: string, currency: string): bigint | null {
  const normalized = value.trim().replace(/,/g, "");
  const precision = currencyPrecision(currency);
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) return null;

  const fraction = match[3] ?? "";
  if (fraction.length > precision) return null;

  const scale = 10n ** BigInt(precision);
  const fractionUnits = BigInt((fraction + "0".repeat(precision)).slice(0, precision) || "0");
  const units = BigInt(match[2]) * scale + fractionUnits;
  return match[1] === "-" ? -units : units;
}

export function isPositiveMoney(value: string, currency: string): boolean {
  const minorUnits = parseMinorUnits(value, currency);
  return minorUnits !== null && minorUnits > 0n;
}

export function isNonZeroMoney(value: string, currency: string): boolean {
  const minorUnits = parseMinorUnits(value, currency);
  return minorUnits !== null && minorUnits !== 0n;
}

export function minorUnitsToMajorNumber(minorUnits: bigint, currency: string): number {
  return Number(minorUnits) / 10 ** currencyPrecision(currency);
}

/** The decimal string a record stores, the reverse of parseMinorUnits. */
export function minorUnitsToText(minorUnits: bigint, currency: string): string {
  const precision = currencyPrecision(currency);
  const digits = (minorUnits < 0n ? -minorUnits : minorUnits).toString().padStart(precision + 1, "0");
  const whole = digits.slice(0, digits.length - precision);
  const fraction = digits.slice(digits.length - precision).replace(/0+$/, "");
  const sign = minorUnits < 0n ? "-" : "";
  return sign + [whole, fraction].filter(Boolean).join(".");
}

/** What stands before an amount: `$` for the home currency, the code for any other. */
export function currencyMark(currency: string): string {
  return currency.trim().toUpperCase() === "TWD" ? "$" : currency;
}

function markedAmount(digits: string, currency: string): string {
  const mark = currencyMark(currency);
  if (mark !== "$") return `${mark} ${digits}`.trim();
  return digits.startsWith("-") ? `-$${digits.slice(1)}` : `$${digits}`;
}

/**
 * The one place a money value becomes text. Every surface that shows an amount
 * calls this, so a ledger row and the section total above it cannot disagree on
 * grouping or decimals — which is the drift that left rows printing
 * `1234567` directly underneath a `小計 1,234,887`.
 */
export function formatAmount(value: number, currency: string): string {
  return markedAmount(new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value), currency);
}

/**
 * Formats an amount the way a record stores it (a decimal string). A value the
 * currency cannot represent falls back to the raw text rather than printing NaN.
 */
export function formatAmountString(amount: string, currency: string): string {
  const minorUnits = parseMinorUnits(amount, currency);
  if (!amount.trim()) return "";
  if (minorUnits === null) {
    return markedAmount(amount, currency);
  }
  return formatAmount(minorUnitsToMajorNumber(minorUnits, currency), currency);
}

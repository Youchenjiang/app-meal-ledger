import { t } from "../i18n";

const DAY_MS = 86_400_000;

// Local calendar date (YYYY-MM-DD). toISOString would return the UTC date,
// which trails the local calendar for time zones east of UTC in the early hours.
export function localToday(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Month/day, with the year only when it is not the current one. */
export function shortDate(date: string, today: string): string {
  const [year, month, day] = date.split("-");
  if (!day) return date;
  const monthDay = `${Number(month)}/${Number(day.slice(0, 2))}`;
  return year === today.slice(0, 4) ? monthDay : `${year}/${monthDay}`;
}

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/**
 * A date the way people say it: 今天, 昨天, then month/day with the weekday, and
 * the year only when it is not the current one.
 */
export function friendlyDate(date: string, today: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return date;
  const target = new Date(`${match[0]}T00:00:00`);
  const reference = new Date(`${today}T00:00:00`);
  const difference = Math.round((reference.getTime() - target.getTime()) / DAY_MS);
  if (difference === 0) return t("date.today");
  if (difference === 1) return t("date.yesterday");
  if (difference === 2) return t("date.dayBefore");
  return t("date.withWeekday", { day: shortDate(date, today), weekday: t(`date.weekday.${WEEKDAY_KEYS[target.getDay()]}`) });
}

/** 12 月, with the year only when it is not the current one. */
export function friendlyMonth(month: string, today: string): string {
  const [year, number] = month.split("-");
  if (!number) return month;
  const name = t(`date.month.${Number(number)}`);
  return year === today.slice(0, 4) ? name : t("date.monthOfYear", { year, month: name });
}

/** Moves a YYYY-MM by whole months. */
export function shiftMonth(month: string, months: number): string {
  const [year, number] = month.split("-").map(Number);
  return localToday(new Date(year, number - 1 + months, 1)).slice(0, 7);
}

/** The last months up to this one, the oldest first. */
export function monthsUntil(month: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => shiftMonth(month, index + 1 - count));
}

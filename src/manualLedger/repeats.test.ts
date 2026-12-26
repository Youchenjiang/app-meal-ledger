import { describe, expect, test } from "vitest";
import type { LocalAccount } from "./accounts";
import type { LocalLedgerRecord } from "./records";
import { addMonthsClamped, firstRepeatDate, nextRepeatDate, planRepeats, recordRepeat, returnRepeat, skipRepeat, withRepeatDate } from "./repeats";

const accounts: LocalAccount[] = [
  { id: "bank", name: "銀行", currency: "TWD" },
  { id: "card", name: "悠遊卡", currency: "TWD" },
];

function entry(overrides: Partial<LocalLedgerRecord> = {}): LocalLedgerRecord {
  return {
    id: "rent", idempotencyKey: "k", userId: "local-user", kind: "expense", status: "local-only", recordState: "active", version: 1,
    localDate: "2026-10-05", accountId: "bank", accountName: "銀行", amount: "12000", currency: "TWD", category: "居住",
    counterparty: "房東", counterpartyMissing: false, itemName: "房租", itemNameMissing: false,
    transferAccountId: "", transferAccountName: "", transferMode: "same-currency", destinationAmount: "", destinationCurrency: "",
    feeAccountId: "", feeAccountName: "", feeAmount: "", feeCurrency: "", feeCategory: "",
    refundReason: "", refundSubtype: "refund", refundLinkedRecordId: "", refundExcessHandling: "unclassified",
    recurrenceChoice: "auto-record-next-cycle", recurrenceAmountMode: "fixed", recurrenceStatus: "active",
    repeatDay: 5, repeatNext: "2026-11-05",
    reason: "", timePrecision: "day", periodStart: "", periodEnd: "", note: "十月的", createdAt: "2026-10-05T00:00:00Z", updatedAt: "2026-10-05T00:00:00Z",
    ...overrides,
  };
}

function options() {
  let count = 0;
  return { userId: "local-user", now: "2026-12-26T00:00:00Z", newId: () => `n${count += 1}` };
}

const active = (records: LocalLedgerRecord[]) => records.filter((record) => record.recordState === "active" && record.recurrenceStatus === "active").map((record) => record.id);

describe("monthly dates", () => {
  test("the 31st comes back as the last day of a short month and then as the 31st", () => {
    expect(addMonthsClamped("2026-01-31", 1, 31)).toBe("2026-02-28");
    expect(addMonthsClamped("2026-02-28", 1, 31)).toBe("2026-03-31");
  });

  test("a repeat starts from today, not from the months gone by", () => {
    expect(firstRepeatDate("2026-08-17", "2026-12-26")).toBe("2027-01-17");
    expect(firstRepeatDate("2026-11-26", "2026-12-26")).toBe("2026-12-26");
  });

  test("going on after a pause, or moving the first entry, sets a new day; a later occurrence keeps its own", () => {
    const paused = entry({ recurrenceStatus: "paused" });
    expect(withRepeatDate({ ...paused, recurrenceStatus: "active" }, paused, "2026-12-26").repeatNext).toBe("2027-01-05");
    const first = entry({ localDate: "2026-12-20", repeatDay: 20, repeatNext: "2027-01-20" });
    expect(withRepeatDate({ ...first, localDate: "2026-12-22" }, first, "2026-12-26")).toMatchObject({ repeatDay: 22, repeatNext: "2027-01-22" });
    const later = { ...first, repeatOf: "before" };
    expect(withRepeatDate({ ...later, localDate: "2026-12-22" }, later, "2026-12-26").repeatNext).toBe("2027-01-20");
  });
});

describe("every week and every year", () => {
  test("a week later is the same weekday, and a year later the same day", () => {
    expect(firstRepeatDate("2026-12-23", "2026-12-26", undefined, "week")).toBe("2026-12-30");
    expect(firstRepeatDate("2026-12-02", "2026-12-26", undefined, "week")).toBe("2026-12-30");
    expect(firstRepeatDate("2024-02-29", "2026-12-26", undefined, "year")).toBe("2027-02-28");
    expect(firstRepeatDate("2026-10-31", "2026-11-01", undefined, "two-months")).toBe("2026-12-31");
    expect(firstRepeatDate("2026-10-31", "2026-11-01", undefined, "quarter")).toBe("2027-01-31");
    expect(firstRepeatDate("2026-08-31", "2026-11-01", undefined, "half-year")).toBe("2027-02-28");
  });

  test("changing how often sets the next day anew", () => {
    const monthly = entry({ localDate: "2026-12-23", repeatDay: 23, repeatNext: "2027-01-23" });
    expect(withRepeatDate({ ...monthly, repeatEvery: "week" }, monthly, "2026-12-26").repeatNext).toBe("2026-12-30");
    expect(withRepeatDate({ ...monthly, repeatEvery: "month" }, monthly, "2026-12-26").repeatNext).toBe("2027-01-23");
  });

  test("records every missed week, takes a lesson written by hand for its own week only, and skips one", () => {
    const lesson = entry({ id: "piano", itemName: "鋼琴課", amount: "800", localDate: "2026-12-02", repeatDay: 2, repeatEvery: "week", repeatNext: "2026-12-09" });
    const byHand = entry({ id: "hand", itemName: "鋼琴課", amount: "800", localDate: "2026-12-16", recurrenceStatus: "inactive", recurrenceChoice: "current-cycle-only", repeatNext: undefined, repeatDay: undefined });
    const plan = planRepeats([lesson, byHand], accounts, "2026-12-26", options());
    expect(plan.created.map(({ localDate }) => localDate)).toEqual(["2026-12-09", "2026-12-23"]);
    expect(plan.records.find(({ id }) => id === plan.created[1].id)).toMatchObject({ repeatEvery: "week", repeatNext: "2026-12-30" });
    expect(skipRepeat([lesson], "piano", "2026-12-09")[0].repeatNext).toBe("2026-12-16");
  });
});

describe("what came due", () => {
  test("records every missed month by itself, and the last one carries the repeat", () => {
    const plan = planRepeats([entry()], accounts, "2026-12-26", options());
    expect(plan.created.map(({ localDate, amount, note }) => [localDate, amount, note])).toEqual([["2026-11-05", "12000", ""], ["2026-12-05", "12000", ""]]);
    expect(active(plan.records)).toEqual([plan.created[1].id]);
    expect(plan.records.find((record) => record.id === plan.created[1].id)).toMatchObject({ repeatNext: "2027-01-05" });
    // Running again finds nothing, and hands back the same list.
    const again = planRepeats(plan.records, accounts, "2026-12-26", options());
    expect(again.created).toEqual([]);
    expect(again.records).toBe(plan.records);
  });

  test("asks about what the user wanted to be asked about", () => {
    const plan = planRepeats([entry({ recurrenceChoice: "prompt-next-cycle" })], accounts, "2026-12-26", options());
    expect(plan.created).toEqual([]);
    expect(plan.due.map(({ date }) => date)).toEqual(["2026-11-05"]);
  });

  test("a paused, stopped or deleted entry does nothing", () => {
    const quiet = [entry({ recurrenceStatus: "paused" }), entry({ id: "b", recurrenceStatus: "cancelled" }), entry({ id: "c", recordState: "voided" })];
    expect(planRepeats(quiet, accounts, "2026-12-26", options())).toMatchObject({ created: [], due: [] });
  });

  test("an entry from before the app kept its word is asked about once, for the latest month only", () => {
    const old = entry({ repeatNext: undefined, repeatDay: undefined, localDate: "2026-05-05" });
    expect(nextRepeatDate(old, "2026-12-26")).toBe("2026-12-05");
    const plan = planRepeats([old], accounts, "2026-12-26", options());
    expect(plan.created).toEqual([]);
    expect(plan.due.map(({ date }) => date)).toEqual(["2026-12-05"]);
    const answered = recordRepeat(plan.records, old, "2026-12-05", "12000", accounts, options());
    expect(planRepeats(answered?.records ?? [], accounts, "2027-01-05", options()).created).toHaveLength(1);
  });

  test("a month written down by hand is not recorded twice", () => {
    const byHand = entry({ id: "hand", localDate: "2026-11-03", recurrenceChoice: "current-cycle-only", recurrenceStatus: "inactive", repeatNext: undefined });
    const plan = planRepeats([entry(), byHand], accounts, "2026-11-20", options());
    expect(plan.created).toEqual([]);
    expect(active(plan.records)).toEqual(["hand"]);
    expect(plan.records[1]).toMatchObject({ repeatNext: "2026-12-05" });
    // Another price is another purchase.
    expect(planRepeats([entry(), { ...byHand, amount: "300" }], accounts, "2026-11-20", options()).created).toHaveLength(1);
  });

  test("asks instead when the account is no longer used or would go below zero", () => {
    const closed = accounts.map((account) => ({ ...account, closedAt: "2026-11-01" }));
    expect(planRepeats([entry()], closed, "2026-11-20", options())).toMatchObject({ created: [], due: [{ date: "2026-11-05" }] });
    expect(planRepeats([entry()], accounts, "2026-11-20", { ...options(), allows: () => false })).toMatchObject({ created: [], due: [{ date: "2026-11-05" }] });
  });

  test("a transfer brings its fee along, under the names the accounts have now", () => {
    const transfer = entry({ kind: "transfer", itemName: "", counterparty: "", category: "", accountName: "舊名", transferAccountId: "card", transferAccountName: "悠遊卡", amount: "500", feeAccountId: "bank", feeAccountName: "舊名", feeAmount: "15", feeCurrency: "TWD", feeCategory: "手續費" });
    const fee = entry({ id: "fee", linkedRecordId: "rent", amount: "15", recurrenceStatus: "inactive" });
    const plan = planRepeats([transfer, fee], accounts, "2026-11-20", options());
    expect(plan.created.map(({ kind, amount, accountName }) => [kind, amount, accountName])).toEqual([["transfer", "500", "銀行"], ["expense", "15", "銀行"]]);
    expect(active(plan.records)).toEqual([plan.created[0].id]);
  });
});

describe("answers", () => {
  test("a new amount is what the next month starts from", () => {
    const result = recordRepeat([entry()], entry(), "2026-11-05", "13000", accounts, options());
    expect(result?.created[0]).toMatchObject({ amount: "13000", recurrenceStatus: "active", repeatOf: "rent" });
    expect(result?.records[0]).toMatchObject({ amount: "12000", recurrenceStatus: "inactive", version: 1 });
    expect(recordRepeat([entry()], entry(), "2026-11-05", "abc", accounts, options())).toBeNull();
  });

  test("not this time moves on to the next month", () => {
    expect(skipRepeat([entry()], "rent", "2026-11-05")[0]).toMatchObject({ repeatNext: "2026-12-05", recurrenceStatus: "active" });
  });

  test("deleting one month keeps the repeat, without writing the deleted one back", () => {
    const { records, created } = planRepeats([entry()], accounts, "2026-11-20", options());
    const deleted = returnRepeat(records, created[0].id).filter((record) => record.id !== created[0].id);
    expect(deleted[0]).toMatchObject({ id: "rent", recurrenceStatus: "active", repeatNext: "2026-12-05" });
    expect(planRepeats(deleted, accounts, "2026-11-20", options()).created).toEqual([]);
  });

  test("undoing an answer asks again", () => {
    const source = entry({ recurrenceChoice: "prompt-next-cycle" });
    const answered = recordRepeat([source], source, "2026-11-05", "12000", accounts, options());
    const undone = returnRepeat(answered?.records ?? [], answered?.created[0].id ?? "").slice(0, 1);
    expect(planRepeats(undone, accounts, "2026-11-20", options()).due.map(({ date }) => date)).toEqual(["2026-11-05"]);
  });
});

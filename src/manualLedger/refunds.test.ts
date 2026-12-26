import { expect, test } from "vitest";
import type { LocalLedgerRecord } from "./records";
import { leftToRefund, refundShares } from "./refunds";

const expense = (id: string, amount: string, currency = "TWD") => ({ id, kind: "expense", recordState: "active", amount, currency }) as LocalLedgerRecord;
const payback = (amount: string, ids: string[]) => ({ id: `payback-${amount}`, kind: "refund", recordState: "active", refundSubtype: "payback", amount, currency: "TWD", refundLinkedRecordId: ids[0] ?? "", refundLinkedRecordIds: ids }) as LocalLedgerRecord;
const amounts = (record: LocalLedgerRecord, records: LocalLedgerRecord[]) => refundShares(record, records).map(({ amount }) => Number(amount));

test("shares a payback out by what each expense cost, down to the last dollar", () => {
  const records = [expense("a", "300"), expense("b", "100"), expense("c", "50")];
  const shares = amounts(payback("451", ["a", "b", "c"]), records);
  expect(shares.reduce((sum, share) => sum + share, 0)).toBe(451);
  expect(shares[0]).toBeGreaterThan(shares[1]);
  expect(shares[1]).toBeGreaterThan(shares[2]);
  expect(amounts(payback("400", ["a", "b"]), records)).toEqual([300, 100]);
  expect(amounts(payback("120", ["a"]), records)).toEqual([120]);
});

test("shares evenly between currencies and never gives an expense nothing", () => {
  expect(amounts(payback("100", ["a", "b"]), [expense("a", "300"), expense("b", "9000", "JPY")])).toEqual([50, 50]);
  expect(amounts(payback("2", ["a", "b"]), [expense("a", "9999"), expense("b", "1")])).toEqual([1, 1]);
  expect(amounts(payback("1", ["a", "b"]), [])).toEqual([]);
});

test("knows what is left of an expense after the money that came back", () => {
  const lunch = expense("a", "300");
  const records = [lunch, expense("b", "100"), payback("200", ["a", "b"]), payback("30", ["a"]), { ...payback("50", ["a"]), recordState: "voided" as const }];
  expect(leftToRefund(lunch, records)).toBe(120);
  expect(leftToRefund(lunch, [...records, payback("500", ["a"])])).toBe(0);
});

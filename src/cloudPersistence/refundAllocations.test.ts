import { expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { refundAllocations } from "./refundAllocations";

const expense = (id: string, amount: string, currency = "TWD") => ({ id, kind: "expense", amount, currency }) as LocalLedgerRecord;
const payback = (amount: string, ids: string[]) => ({ id: "payback", kind: "refund", refundSubtype: "payback", amount, currency: "TWD", refundLinkedRecordId: ids[0] ?? "", refundLinkedRecordIds: ids }) as LocalLedgerRecord;
const amounts = (record: LocalLedgerRecord, records: LocalLedgerRecord[]) => refundAllocations(record, records)[record.id]?.map(({ amount }) => Number(amount));

test("shares a payback out by what each expense cost, down to the last dollar", () => {
  const records = [expense("a", "300"), expense("b", "100"), expense("c", "50")];
  const shares = amounts(payback("451", ["a", "b", "c"]), records);
  expect(shares.reduce((sum, share) => sum + share, 0)).toBe(451);
  expect(shares[0]).toBeGreaterThan(shares[1]);
  expect(shares[1]).toBeGreaterThan(shares[2]);
  expect(amounts(payback("400", ["a", "b"]), records)).toEqual([300, 100]);
});

test("shares evenly between currencies and never gives an expense nothing", () => {
  expect(amounts(payback("100", ["a", "b"]), [expense("a", "300"), expense("b", "9000", "JPY")])).toEqual([50, 50]);
  expect(amounts(payback("2", ["a", "b"]), [expense("a", "9999"), expense("b", "1")])).toEqual([1, 1]);
});

test("leaves a single link, and a total too small to share, alone", () => {
  expect(refundAllocations(payback("100", ["a"]), [expense("a", "300")])).toEqual({});
  expect(refundAllocations(payback("1", ["a", "b"]), [])).toEqual({});
});

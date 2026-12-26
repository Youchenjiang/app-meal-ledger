import { expect, test } from "vitest";
import { balanceMeaning, isCreditCard } from "./balanceMeaning";
import type { LocalLedgerRecord } from "./records";

const cash = { id: "a", name: "現金" };
const record = (over: Partial<LocalLedgerRecord>) => ({ id: "r", accountId: "a", kind: "expense", recordState: "confirmed", ...over } as LocalLedgerRecord);

test("below zero without a starting amount is not a debt", () => {
  expect(balanceMeaning(cash, -180, [record({})])).toBe("unknown");
  expect(balanceMeaning(cash, 0, [])).toBe("money");
  expect(balanceMeaning(cash, -180, [record({ kind: "fund-addition" })])).toBe("money");
  expect(balanceMeaning(cash, -180, [record({ kind: "adjustment" })])).toBe("money");
  expect(balanceMeaning(cash, -180, [record({ kind: "fund-addition", recordState: "voided" })])).toBe("unknown");
  expect(balanceMeaning(cash, -180, [record({ kind: "fund-addition", accountId: "b" })])).toBe("unknown");
});

test("a credit card below zero is what is left to pay", () => {
  expect(balanceMeaning({ id: "a", name: "台新", accountType: "card" }, -500, [])).toBe("owed");
  expect(balanceMeaning({ id: "a", name: "玉山信用卡" }, -500, [])).toBe("owed");
});

test("a card is told by its type, and by its name only when it has none", () => {
  expect(isCreditCard({ name: "玉山卡" })).toBe(true);
  expect(isCreditCard({ name: "悠遊卡" })).toBe(false);
  expect(isCreditCard({ name: "郵局金融卡" })).toBe(false);
  expect(isCreditCard({ name: "玉山信用卡", accountType: "bank" })).toBe(false);
});

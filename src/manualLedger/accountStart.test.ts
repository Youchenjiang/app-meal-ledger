import { describe, expect, it } from "vitest";
import { earlierStarts } from "./accountStart";
import type { LocalLedgerRecord } from "./records";

const accounts = [{ id: "a", name: "郵局", currency: "TWD" }, { id: "b", name: "錢包", currency: "TWD" }] as never;
const record = (id: string, patch: Partial<LocalLedgerRecord>) => ({ id, kind: "expense", recordState: "active", localDate: "2026-11-10", amount: "95", currency: "TWD", counterparty: "", accountId: "a", ...patch }) as LocalLedgerRecord;
const start = record("start", { kind: "fund-addition", counterparty: "Initial funds", localDate: "2026-12-26", amount: "12000" });
const move = (records: LocalLedgerRecord[], ids = ["1", "2", "3"]) => earlierStarts(ids, accounts, records).map(({ recordId, to: { localDate, amount } }) => [recordId, localDate, amount]);

describe("earlierStarts", () => {
  it("moves the start to before older entries, so today's balance stays", () => {
    const records = [start, record("record-1", { localDate: "2026-11-03", amount: "350" }), record("record-2", { localDate: "2026-11-05" }), record("record-3", { localDate: "2026-12-27", amount: "60" }), record("record-4", { localDate: "2026-11-01" })];
    expect(move(records)).toEqual([["start", "2026-11-03", "12445"]]);
  });

  it("reads an entry without a day by its month", () => {
    const month = record("record-1", { localDate: "", periodStart: "2026-11-01", periodEnd: "2026-11-30", amount: "300" });
    expect(move([start, month])).toEqual([["start", "2026-11-01", "12300"]]);
    expect(move([start, { ...month, periodStart: "2026-12-01", periodEnd: "2026-12-31" }])).toEqual([]);
  });

  it("still knows the day of the user's figure when a later month comes in after an earlier one", () => {
    const [october] = earlierStarts(["1"], accounts, [start, record("record-1", { localDate: "2026-10-05", amount: "100" })]);
    const moved = { ...start, ...october.to };
    expect(move([moved, record("record-2", { localDate: "2026-11-05", amount: "40" })])).toEqual([["start", "2026-10-05", "12140"]]);
    expect(move([moved, record("record-2", { localDate: "2026-12-26", amount: "40" })])).toEqual([]);
  });

  it("follows money moved between two accounts", () => {
    const wallet = record("wallet", { kind: "fund-addition", counterparty: "Initial funds", accountId: "b", localDate: "2026-12-01", amount: "5000" });
    expect(move([start, wallet, record("record-1", { kind: "transfer", transferAccountId: "b", amount: "3000" })])).toEqual([["start", "2026-11-10", "15000"], ["wallet", "2026-11-10", "2000"]]);
  });

  it("offers nothing without older entries, without a start, with a start from the same file, or when it would be below zero", () => {
    const older = record("record-1", { localDate: "2026-11-03" });
    expect(move([start, { ...older, localDate: "2026-12-26" }])).toEqual([]);
    expect(move([older])).toEqual([]);
    expect(move([{ ...start, id: "record-2" }, older])).toEqual([]);
    expect(move([start, { ...older, kind: "income", amount: "50000" }])).toEqual([]);
  });
});

import { expect, test } from "vitest";
import type { LocalLedgerRecord } from "../manualLedger/records";
import { keepCloudVersion, keepDeviceVersion, recordDifferences } from "./conflicts";

const device = {
  id: "record-1", version: 2, status: "local-only", recordState: "active", localDate: "2026-12-26", accountName: "現金", amount: "120", currency: "TWD", category: "餐飲",
  counterparty: "麵店", itemName: "牛肉麵", note: "加蛋", tags: ["朋友", "旅行"], recurrenceChoice: "auto-record-next-cycle",
} as LocalLedgerRecord;
const cloud = { ...device, id: "cloud-id", version: 5, restoredVersion: 5, status: "synced", amount: "150", note: "", tags: ["旅行", "朋友"], recurrenceChoice: "current-cycle-only" } as LocalLedgerRecord;

test("shows only what differs", () => {
  const differences = recordDifferences(device, { ...cloud, recordState: "voided" }, (item) => item.amount, (item) => item.recordState);
  expect(differences).toEqual([
    { field: "state", device: "active", cloud: "voided" },
    { field: "amount", device: "120", cloud: "150" },
    { field: "note", device: "加蛋", cloud: "" },
  ]);
});

test("keeping this device's makes it the version after the cloud's", () => {
  const { record, auditEvent } = keepDeviceVersion(device, cloud, "2026-12-27T00:00:00.000Z");
  expect(record).toMatchObject({ id: "record-1", amount: "120", version: 6, restoredVersion: 5, status: "local-only", idempotencyKey: "record:record-1:v6" });
  expect(auditEvent.targetId).toBe("record-1");
});

test("keeping the cloud's leaves the entry's own id and its recurrence", () => {
  expect(keepCloudVersion(device, cloud)).toMatchObject({ id: "record-1", amount: "150", version: 5, status: "synced", recurrenceChoice: "auto-record-next-cycle" });
});

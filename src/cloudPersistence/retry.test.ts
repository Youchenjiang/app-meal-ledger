import { describe, expect, test } from "vitest";
import { classifyCloudError, nextRetryAt } from "./retry";

describe("cloud retry policy", () => {
  test("does not retry ownership or validation errors", () => {
    expect(classifyCloudError({ message: "denied", code: "42501" }, "ledger_records")).toMatchObject({ code: "ownership", retryable: false });
    expect(classifyCloudError({ message: "invalid", code: "23514" }, "ledger_records")).toMatchObject({ code: "validation", retryable: false });
  });

  test("tells the user in their own words and keeps the answer of the cloud beside it", () => {
    expect(classifyCloudError({ message: "fetch failed" }, "ledger_records")).toMatchObject({ code: "transport", retryable: true, message: "現在連不上雲端。記錄都還在這台裝置，等一下會再試。", detail: "fetch failed" });
  });

  test("names the answer of a cloud that was reached but could not take the entry", () => {
    expect(classifyCloudError({ message: "Could not find the function", code: "PGRST202" }, "ledger_records")).toMatchObject({ retryable: true, message: expect.stringContaining("代號 PGRST202") });
  });

  test("uses bounded exponential retry delays", () => {
    const now = new Date("2026-07-13T00:00:00.000Z");
    expect(nextRetryAt(1, now)).toBe("2026-07-13T00:00:01.000Z");
    expect(nextRetryAt(2, now)).toBe("2026-07-13T00:00:02.000Z");
    expect(nextRetryAt(4, now)).toBe("2026-07-13T00:00:08.000Z");
    expect(nextRetryAt(40, now)).toBe("2026-07-13T00:05:00.000Z");
  });
});

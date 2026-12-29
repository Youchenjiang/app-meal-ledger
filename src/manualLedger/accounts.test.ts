import { describe, expect, test } from "vitest";
import { accountsToOffer, createLocalAccount } from "./accounts";

describe("local account setup", () => {
  test("offers accounts in use, and a closed one only where it is already chosen", () => {
    const accounts = [{ name: "現金" }, { name: "舊卡", closedAt: "2026-12-26T00:00:00.000Z" }];
    expect(accountsToOffer(accounts).map((account) => account.name)).toEqual(["現金"]);
    expect(accountsToOffer(accounts, "舊卡").map((account) => account.name)).toEqual(["現金", "舊卡"]);
  });

  test("trims a new account before it is available to entry forms", () => {
    expect(createLocalAccount("  Daily wallet  ", "TWD", "account-1")).toEqual({
      id: "account-1",
      name: "Daily wallet",
      currency: "TWD",
    });
  });

  test("rejects blank account names and currencies", () => {
    expect(createLocalAccount("   ", "TWD", "account-1")).toBeNull();
    expect(createLocalAccount("Daily wallet", "   ", "account-1")).toBeNull();
  });
});

import { describe, expect, test, vi } from "vitest";
import type { LocalAccount } from "../manualLedger/accounts";
import { bootstrapReferences, type ReferenceBootstrapClient } from "./bootstrap";
import { cloudAccountId } from "./mappers";

const accounts: LocalAccount[] = [
  { id: "account-local-1", name: "Cash", currency: "TWD" },
];

function client(options: { omitTable?: string; accounts?: Array<{ id: string; name: string }> } = {}): ReferenceBootstrapClient & {
  calls: string[];
  conflicts: string[];
  rowsByTable: Record<string, Array<Record<string, unknown>>>;
} {
  const calls: string[] = [];
  const conflicts: string[] = [];
  const rowsByTable: Record<string, Array<Record<string, unknown>>> = {};
  return {
    calls,
    conflicts,
    rowsByTable,
    accounts: () => Promise.resolve({ data: options.accounts ?? [], error: null }),
    from(table: string) {
      return {
        upsert: vi.fn((rows: Array<Record<string, unknown>>, upsertOptions?: { onConflict?: string }) => ({
          select: vi.fn(() => {
            calls.push(table);
            conflicts.push(upsertOptions?.onConflict ?? "");
            rowsByTable[table] = rows;
            if (options.omitTable === table) return Promise.resolve({ data: [], error: null });
            return Promise.resolve({
              data: rows.map((row, index) => ({
                id: options.accounts && table === "accounts" ? row.id : `remote-${table}-${index}`,
                name: row.name,
                alias: row.alias,
              })),
              error: null,
            });
          }),
        })),
      };
    },
  } as ReferenceBootstrapClient & {
    calls: string[];
    conflicts: string[];
    rowsByTable: Record<string, Array<Record<string, unknown>>>;
  };
}

describe("cloud reference bootstrap", () => {
  test("upserts names and returns remote reference maps", async () => {
    const mock = client();
    const result = await bootstrapReferences(mock, {
      userId: "user-1",
      accounts,
      categories: ["Daily", "Daily"],
      aliases: [{ alias: "daily-old", canonical: "Daily" }],
      tags: ["Subscription"],
      events: ["Trip"],
    });

    expect(result).toEqual({
      ok: true,
      references: {
        accountIds: { "account-local-1": "remote-accounts-0" },
        categoryIds: { Daily: "remote-categories-0" },
        merchantIds: {},
        tagIds: { Subscription: "remote-tags-0" },
        eventIds: { Trip: "remote-events-0" },
      },
    });
    expect(mock.calls).toEqual(["accounts", "categories", "category_aliases", "tags", "events"]);
    expect(mock.conflicts).toEqual(["id", "user_id,parent_key,name", "user_id,alias", "user_id,name", "user_id,name"]);
  });

  test("does not continue when a reference response is incomplete", async () => {
    const mock = client({ omitTable: "categories" });
    const result = await bootstrapReferences(mock, {
      userId: "user-1",
      accounts,
      categories: ["Daily"],
      tags: ["Subscription"],
    });

    expect(result).toEqual({ ok: false, table: "categories", message: "雲端還沒準備好，先留在這台裝置（Daily）。" });
    expect(mock.calls).toEqual(["accounts", "categories"]);
  });

  test("skips empty optional reference groups", async () => {
    const mock = client();
    await bootstrapReferences(mock, { userId: "user-1", accounts });

    expect(mock.calls).toEqual(["accounts"]);
  });

  test("bootstraps merchant names with a normalized uniqueness key", async () => {
    const mock = client();
    const result = await bootstrapReferences(mock, { userId: "user-1", accounts, merchants: [" Market ", "market"] });

    expect(result).toMatchObject({ ok: true, references: { merchantIds: { Market: "remote-merchants-0" } } });
    expect(mock.calls).toEqual(["accounts", "merchants"]);
    expect(mock.conflicts).toEqual(["id", "user_id,normalized_name"]);
  });

  test("bootstraps aliases with the resolved category reference", async () => {
    const mock = client();
    const result = await bootstrapReferences(mock, {
      userId: "user-1",
      accounts,
      categories: ["Daily"],
      aliases: [
        { alias: " daily-old ", canonical: "Daily" },
        { alias: "DAILY-OLD", canonical: "Daily" },
      ],
    });

    expect(result).toMatchObject({ ok: true });
    expect(mock.calls).toEqual(["accounts", "categories", "category_aliases"]);
    expect(mock.conflicts).toEqual(["id", "user_id,parent_key,name", "user_id,alias"]);
    expect(mock.rowsByTable.category_aliases).toEqual([expect.objectContaining({
      user_id: "user-1",
      category_id: "remote-categories-0",
      alias: "daily-old",
      review_required: true,
    })]);
  });

  test("a renamed account keeps its id, and one known only by name is used as it is", async () => {
    const cash = { id: "account-local-1", name: "Wallet", currency: "TWD" };
    const bank = { id: "account-local-2", name: "Bank", currency: "TWD" };
    const cashId = cloudAccountId(cash.id, "user-1");
    const mock = client({ accounts: [{ id: cashId, name: "Cash" }, { id: "from-another-phone", name: "Bank" }] });

    const result = await bootstrapReferences(mock, { userId: "user-1", accounts: [cash, bank] });

    expect(result).toMatchObject({ ok: true, references: { accountIds: { [cash.id]: cashId, [bank.id]: "from-another-phone" } } });
    expect(mock.rowsByTable.accounts.map((row) => [row.id, row.name])).toEqual([[cashId, "Wallet"], ["from-another-phone", "Bank"]]);
  });

  test("an account not edited here leaves the name another phone gave it", async () => {
    const cloudId = cloudAccountId(accounts[0].id, "user-1");
    const mock = client({ accounts: [{ id: cloudId, name: "Wallet" }] });

    const result = await bootstrapReferences(mock, { userId: "user-1", accounts, changedAccountIds: new Set() });

    expect(result).toMatchObject({ ok: true, references: { accountIds: { "account-local-1": cloudId } } });
    expect(mock.calls).toEqual([]);
  });
});

import { t } from "../i18n";
import type { LocalAccount } from "../manualLedger/accounts";
import type { TaxonomyAliasSeed } from "../taxonomy/defaults";
import { mapLocalAccount } from "./mappers";
import { classifyCloudError } from "./retry";
import type { CloudMutationError, CloudReferenceMap, CloudRow } from "./contracts";

type ReferenceTable = {
  upsert(values: CloudRow | CloudRow[], options?: { onConflict?: string }): {
    select(columns: string): PromiseLike<{ data?: unknown; error: CloudMutationError | null }>;
  };
};

export type ReferenceBootstrapClient = {
  /** The id and name of every account the user has in the cloud. */
  accounts(): PromiseLike<{ data?: unknown; error: CloudMutationError | null }>;
  from(table: string): ReferenceTable;
};

export type ReferenceBootstrapInput = {
  userId: string;
  accounts: LocalAccount[];
  /** Accounts edited on this device since the last sync; the others keep what the cloud has. */
  changedAccountIds?: ReadonlySet<string>;
  categories?: string[];
  aliases?: TaxonomyAliasSeed[];
  merchants?: string[];
  tags?: string[];
  events?: string[];
};

export type ReferenceBootstrapFailure = {
  ok: false;
  table: string;
  message: string;
};

export type ReferenceBootstrapResult =
  | { ok: true; references: CloudReferenceMap }
  | ReferenceBootstrapFailure;

function uniqueNames(names: string[] | undefined): string[] {
  return [...new Set((names ?? []).map((name) => name.trim()).filter(Boolean))];
}

function rowsForNames(userId: string, names: string[], includeRootParent = false): CloudRow[] {
  return names.map((name) => ({
    user_id: userId,
    ...(includeRootParent ? { parent_id: null } : {}),
    name,
    kind_scope: "both",
  }));
}

function rowsForMerchants(userId: string, names: string[] | undefined): CloudRow[] {
  const unique = new Map<string, string>();
  for (const name of names ?? []) {
    const trimmed = name.trim();
    if (trimmed && !unique.has(trimmed.toLowerCase())) unique.set(trimmed.toLowerCase(), trimmed);
  }
  return [...unique.entries()].map(([normalizedName, name]) => ({
    user_id: userId,
    name,
    normalized_name: normalizedName,
  }));
}

function rowsForAliases(
  userId: string,
  aliases: TaxonomyAliasSeed[] | undefined,
  categoryIds: Record<string, string>,
): CloudRow[] {
  const unique = new Map<string, TaxonomyAliasSeed>();
  for (const item of aliases ?? []) {
    const alias = item.alias.trim();
    const canonical = item.canonical.trim();
    if (alias && canonical && !unique.has(alias.toLocaleLowerCase())) {
      unique.set(alias.toLocaleLowerCase(), { alias, canonical });
    }
  }

  return [...unique.values()].map((item) => ({
    user_id: userId,
    ...(categoryIds[item.canonical] ? { category_id: categoryIds[item.canonical] } : {}),
    alias: item.alias,
    source: "legacy-import",
    review_required: true,
  }));
}

async function upsertAndMap(
  client: ReferenceBootstrapClient,
  table: string,
  rows: CloudRow[],
  onConflict = "user_id,name",
): Promise<{ ok: true; ids: Record<string, string> } | ReferenceBootstrapFailure> {
  if (rows.length === 0) return { ok: true, ids: {} };

  const result = await client.from(table).upsert(rows, { onConflict }).select("id,name");
  if (result.error) {
    return { ok: false, table, message: classifyCloudError(result.error, table).message };
  }

  const returnedRows = Array.isArray(result.data) ? result.data as CloudRow[] : [];
  const ids: Record<string, string> = {};
  for (const row of returnedRows) {
    if (typeof row.name === "string" && typeof row.id === "string") {
      ids[row.name] = row.id;
    }
  }

  const missing = rows
    .map((row) => row.name)
    .filter((name): name is string => typeof name === "string" && !ids[name]);
  if (missing.length > 0) {
    return { ok: false, table, message: t("cloud.bootstrapMissing", { names: missing.join(", ") }) };
  }

  return { ok: true, ids };
}

/**
 * An account in the cloud never changes its id, because entries point at it.
 * One that is already there under its own id takes the new name; one that is
 * there only by name, from another phone, is used as it is.
 */
async function bootstrapAccounts(
  client: ReferenceBootstrapClient,
  { accounts, changedAccountIds, userId }: ReferenceBootstrapInput,
): Promise<{ ok: true; ids: Record<string, string> } | ReferenceBootstrapFailure> {
  if (accounts.length === 0) return { ok: true, ids: {} };

  const known = await client.accounts();
  if (known.error) return { ok: false, table: "accounts", message: classifyCloudError(known.error, "accounts").message };

  const cloudRows = Array.isArray(known.data) ? known.data as CloudRow[] : [];
  const cloudIds = new Set(cloudRows.map((row) => String(row.id)));
  const idByName = new Map(cloudRows.map((row) => [String(row.name), String(row.id)]));

  const rows = new Map<string, CloudRow>();
  const ids: Record<string, string> = {};
  for (const account of accounts) {
    const row = mapLocalAccount(account, userId);
    const id = idByName.get(account.name) ?? String(row.id);
    ids[account.id] = id;
    const unchanged = cloudIds.has(id) && changedAccountIds !== undefined && !changedAccountIds.has(account.id);
    if (!unchanged && !rows.has(id)) rows.set(id, { ...row, id });
  }

  const saved = await upsertAndMap(client, "accounts", [...rows.values()], "id");
  if (!saved.ok) return saved;
  return { ok: true, ids: Object.fromEntries(accounts.map((account) => [account.id, saved.ids[account.name] ?? ids[account.id]])) };
}

export async function bootstrapReferences(
  client: ReferenceBootstrapClient,
  input: ReferenceBootstrapInput,
): Promise<ReferenceBootstrapResult> {
  const accounts = await bootstrapAccounts(client, input);
  if (!accounts.ok) return accounts;

  const merchants = await upsertAndMap(
    client,
    "merchants",
    rowsForMerchants(input.userId, input.merchants),
    "user_id,normalized_name",
  );
  if (!merchants.ok) return merchants;

  const categories = await upsertAndMap(
    client,
    "categories",
    rowsForNames(input.userId, uniqueNames(input.categories), true),
    "user_id,parent_key,name",
  );
  if (!categories.ok) return categories;

  const aliases = await upsertAndMap(
    client,
    "category_aliases",
    rowsForAliases(input.userId, input.aliases, categories.ids),
    "user_id,alias",
  );
  if (!aliases.ok) return aliases;

  const tags = await upsertAndMap(client, "tags", rowsForNames(input.userId, uniqueNames(input.tags)));
  if (!tags.ok) return tags;

  const events = await upsertAndMap(client, "events", uniqueNames(input.events).map((name) => ({ user_id: input.userId, name })));
  if (!events.ok) return events;

  return {
    ok: true,
    references: {
      accountIds: accounts.ids,
      categoryIds: categories.ids,
      merchantIds: merchants.ids,
      tagIds: tags.ids,
      eventIds: events.ids,
    },
  };
}

import { t } from "../i18n";
import type { CloudFilter, CloudMutationError, CloudPersistenceClient, CloudReader, CloudReadResult, CloudRow } from "./contracts";
import type { ReferenceBootstrapClient } from "./bootstrap";

type RawError = { message?: string; code?: string; details?: string } | null;

type RawResult = {
  data?: unknown;
  error: RawError;
};

type RawFilterBuilder = {
  eq(column: string, value: unknown): RawFilterBuilder;
  order(column: string): RawFilterBuilder;
  range(from: number, to: number): PromiseLike<RawResult>;
  maybeSingle(): PromiseLike<RawResult>;
};

type RawUpsertBuilder = {
  select(columns: string): PromiseLike<RawResult>;
} & PromiseLike<RawResult>;

type RawTable = {
  upsert(values: CloudRow | CloudRow[], options?: { onConflict?: string; ignoreDuplicates?: boolean }): RawUpsertBuilder;
  select(columns: string): RawFilterBuilder;
  delete(): { eq(column: string, value: unknown): PromiseLike<RawResult> };
};

export type RawSupabaseClient = {
  from(table: string): RawTable;
  rpc(name: string, args: Record<string, unknown>): PromiseLike<RawResult>;
};

function normalizeError(error: RawError): CloudMutationError | null {
  if (!error) return null;
  return {
    message: error.message ?? t("cloud.requestFailed"),
    ...(error.code ? { code: error.code } : {}),
    ...(error.details ? { details: error.details } : {}),
  };
}

function normalizeResult(result: RawResult) {
  return { data: result.data, error: normalizeError(result.error) };
}

function normalizeReadResult(result: RawResult): CloudReadResult {
  return { data: (result.data as CloudRow | null | undefined), error: normalizeError(result.error) };
}

export function createSupabasePersistenceClient(raw: RawSupabaseClient): CloudPersistenceClient {
  return {
    from(table: string) {
      return {
        upsert: async (values, options) => normalizeResult(await raw.from(table).upsert(values, options)),
        remove: async (column, value) => normalizeResult(await raw.from(table).delete().eq(column, value)),
        select(columns = "*") {
          let query = raw.from(table).select(columns);
          const filter: CloudFilter = {
            eq(column, value) {
              query = query.eq(column, value);
              return filter;
            },
            async maybeSingle() {
              return normalizeReadResult(await query.maybeSingle());
            },
          };
          return filter;
        },
      };
    },
    async rpc(name, args) {
      return normalizeResult(await raw.rpc(name, args));
    },
  };
}

// The server hands out at most this many rows at a time.
const pageSize = 1000;

export function createSupabaseReader(raw: RawSupabaseClient): CloudReader {
  return {
    async rows(table, columns, orderBy) {
      const data: CloudRow[] = [];
      for (;;) {
        const query = orderBy.reduce((current, column) => current.order(column), raw.from(table).select(columns));
        const result = await query.range(data.length, data.length + pageSize - 1);
        const error = normalizeError(result.error);
        if (error) return { data: [], error };
        const page = Array.isArray(result.data) ? result.data as CloudRow[] : [];
        data.push(...page);
        if (page.length < pageSize) return { data, error: null };
      }
    },
  };
}

export function createSupabaseReferenceBootstrapClient(raw: RawSupabaseClient): ReferenceBootstrapClient {
  return {
    accounts: () => createSupabaseReader(raw).rows("accounts", "id,name", ["id"]),
    from(table: string) {
      return {
        upsert(values, options) {
          return {
            async select(columns: string) {
              return normalizeResult(await raw.from(table).upsert(values, options).select(columns));
            },
          };
        },
      };
    },
  };
}

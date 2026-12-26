// The browser gives a site about 5 million characters of localStorage. Written
// as plain JSON an entry takes about 1,300 of them with its history, most of it
// the same field names over and over, so a few years of entries would not fit.
// A long list is therefore written as a table: the field names once, then one
// row per entry, in which a cell that holds its column's usual value is a 0.
//
// The table has its own key. A build from before it existed reads only the plain
// key; finding nothing there it starts an empty list, which must not be able to
// overwrite the real one.

const COMPACT_FROM = 500;
export const COMPACT_SUFFIX = ".compact";

type Row = Record<string, unknown>;
// 0: the column's usual value. 1: the entry does not have the field.
// A string stands for itself; anything else is wrapped.
type Cell = 0 | 1 | string | readonly [unknown];
type Table = { columns: ReadonlyArray<readonly [name: string, usual: unknown]>; rows: Cell[][] };

function usualValue(values: Iterable<unknown>): unknown {
  const counts = new Map<unknown, number>();
  let usual: unknown = "";
  let most = 0;
  for (const value of values) {
    if (typeof value === "object" && value !== null) continue;
    const count = (counts.get(value) ?? 0) + 1;
    counts.set(value, count);
    if (count > most) {
      most = count;
      usual = value;
    }
  }
  return usual;
}

export function toTable(list: readonly Row[]): Table {
  const names = [...new Set(list.flatMap((row) => Object.keys(row).filter((name) => row[name] !== undefined)))];
  const columns = names.map((name) => [name, usualValue(list.flatMap((row) => row[name] === undefined ? [] : [row[name]]))] as const);
  const rows = list.map((row) => columns.map(([name, usual]): Cell => {
    const value = row[name];
    if (value === undefined) return 1;
    if (value === usual) return 0;
    return typeof value === "string" ? value : [value];
  }));
  return { columns, rows };
}

export function fromTable(table: Table): Row[] {
  return table.rows.map((cells) => {
    const row: Row = {};
    table.columns.forEach(([name, usual], index) => {
      const cell = cells[index];
      if (cell === 1 || cell === undefined) return;
      if (cell === 0) row[name] = usual;
      else row[name] = typeof cell === "string" ? cell : cell[0];
    });
    return row;
  });
}

function parsed(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** The stored list, however it was written; an empty one when there is none. */
export function readList<T extends { id: string }>(key: string): T[] {
  const plain = parsed(key);
  const list = Array.isArray(plain) ? plain as T[] : [];
  const table = parsed(key + COMPACT_SUFFIX) as Table | null;
  if (!table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) return list;
  const stored = fromTable(table) as unknown as T[];
  // Entries under the plain key were added by an older build meanwhile.
  const known = new Set(stored.map((entry) => entry.id));
  return [...stored, ...list.filter((entry) => !known.has(entry.id))];
}

/** Writes the list, or throws and leaves what was stored as it was. */
export function writeList<T extends { id: string }>(key: string, list: readonly T[]): void {
  const storage = window.localStorage;
  if (list.length < COMPACT_FROM) {
    storage.setItem(key, JSON.stringify(list));
    storage.removeItem(key + COMPACT_SUFFIX);
    return;
  }
  const text = JSON.stringify(toTable(list as unknown as Row[]));
  const plain = storage.getItem(key);
  // The plain list goes first: near the limit there is no room for both.
  storage.removeItem(key);
  try {
    storage.setItem(key + COMPACT_SUFFIX, text);
  } catch (error) {
    if (plain !== null) storage.setItem(key, plain);
    throw error;
  }
}

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readList, writeList } from "./listStorage";

type Entry = { id: string; amount: string; missing: boolean; version: number; next: string | null; tags?: string[]; note?: string };

const KEY = "test.list";
const TABLE = `${KEY}.compact`;
const entries = (count: number): Entry[] => Array.from({ length: count }, (_, index) => ({
  id: `entry-${index}`,
  amount: index % 3 === 0 ? "80" : String(index),
  missing: index % 5 === 0,
  version: index % 7,
  next: index % 2 === 0 ? null : "2026-12-26",
  ...(index % 4 === 0 ? { tags: ["旅行", "0"] } : {}),
  ...(index % 6 === 0 ? { note: "" } : {}),
}));

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("list storage", () => {
  test("keeps a short list as plain JSON", () => {
    writeList(KEY, entries(3));
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "")).toEqual(entries(3));
    expect(readList(KEY)).toEqual(entries(3));
  });

  test("gives a long list back exactly, in much less room", () => {
    const list = entries(1200);
    writeList(KEY, entries(3));
    writeList(KEY, list);
    expect(readList(KEY)).toStrictEqual(list);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect((window.localStorage.getItem(TABLE) ?? "").length).toBeLessThan(JSON.stringify(list).length / 2);

    writeList(KEY, list.slice(0, 2));
    expect(window.localStorage.getItem(TABLE)).toBeNull();
    expect(readList(KEY)).toEqual(list.slice(0, 2));
  });

  test("an older build that starts an empty list cannot take the long one away", () => {
    writeList(KEY, entries(600));
    window.localStorage.setItem(KEY, "[]");
    expect(readList(KEY)).toHaveLength(600);
    window.localStorage.setItem(KEY, JSON.stringify([{ id: "added-meanwhile" }, { id: "entry-1" }]));
    expect(readList<Entry>(KEY).map((entry) => entry.id).slice(-2)).toEqual(["entry-599", "added-meanwhile"]);
  });

  test("a full storage throws and keeps the last list that was saved", () => {
    writeList(KEY, entries(3));
    const real = window.localStorage;
    vi.spyOn(window, "localStorage", "get").mockReturnValue({
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => real.removeItem(key),
      setItem: (key: string, value: string) => {
        if (key === TABLE) throw new Error("QuotaExceededError");
        real.setItem(key, value);
      },
    } as Storage);
    expect(() => writeList(KEY, entries(600))).toThrow();
    vi.restoreAllMocks();
    expect(readList(KEY)).toEqual(entries(3));
  });

  test("reads damaged text as an empty list", () => {
    window.localStorage.setItem(KEY, "{");
    window.localStorage.setItem(TABLE, "[1");
    expect(readList(KEY)).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const script = [...readFileSync("index.html", "utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]).find((code) => code.includes("mealledger.reopened")) ?? "";

/** Opens the page in a pretend browser where some of its files may fail to load. */
function openPage(failing: string[]) {
  const listeners = new Map<string, (event: unknown) => void>();
  const reload = vi.fn();
  new Function("window", "location", script)({ addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener) }, { reload });
  for (const file of failing) listeners.get("error")?.({ target: { src: file } });
  listeners.get("load")?.({});
  vi.runAllTimers();
  return reload.mock.calls.length;
}

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

test("opens again when one of the app's files is missing, but not for ever", () => {
  const missing = ["https://app.test/assets/index-1.css", "https://app.test/assets/index-1.js"];
  expect([1, 2, 3, 4].map(() => openPage(missing))).toEqual([1, 1, 1, 0]);
  expect(openPage([])).toBe(0);
  expect(openPage(missing)).toBe(1);
});

test("leaves other failures alone", () => {
  expect(openPage(["blob:https://app.test/photo"])).toBe(0);
});

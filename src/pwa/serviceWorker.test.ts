// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";

const source = readFileSync("src/pwa/serviceWorker.js", "utf8")
  .replace("self.__APP_FILES__", '["/assets/app-1.js"]')
  .replace("self.__APP_BUILD__", '"new"');

type Listener = (event: Record<string, unknown>) => void;

/** Runs the worker against a pretend browser and returns what a page would get. */
function startWorker(network: (url: string) => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const stored = new Map<string, Map<string, Response>>([["mealledger-old", new Map()], ["someone-else", new Map()]]);
  const urlOf = (request: string | { url: string }) => typeof request === "string" ? request : new URL(request.url).pathname;
  const caches = {
    open: async (name: string) => {
      const files = new Map<string, Response>();
      stored.set(name, files);
      return { addAll: async (urls: string[]) => { for (const url of urls) files.set(url, await network(url)); } };
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
    match: async (request: string | { url: string }) => [...stored.values()].map((files) => files.get(urlOf(request))).find(Boolean),
  };
  const fetch = vi.fn((request: string | { url: string }) => network(urlOf(request)));
  const self = { location: { origin: "https://app.test" }, addEventListener: (type: string, listener: Listener) => listeners.set(type, listener) };
  new Function("self", "caches", "fetch", source)(self, caches, fetch);

  const lifecycle = async (type: string) => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
    await work;
  };
  const request = (url: string, options: { mode?: string; method?: string } = {}) => {
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")?.({
      request: { url: new URL(url, "https://app.test").href, method: options.method ?? "GET", mode: options.mode ?? "cors" },
      respondWith: (response: Promise<Response>) => { answer = response; },
    });
    return answer;
  };
  return { fetch, lifecycle, request, stored };
}

describe("service worker", () => {
  let online = true;
  const network = async (url: string) => {
    if (!online) throw new TypeError("Failed to fetch");
    return new Response(`network ${url}`);
  };
  const textOf = async (answer: Promise<Response> | undefined) => (await answer)?.clone().text();

  beforeEach(() => {
    online = true;
    vi.useRealTimers();
  });

  test("opens any page without a network once it has been installed", async () => {
    const worker = startWorker(network);
    await worker.lifecycle("install");
    online = false;

    expect(await textOf(worker.request("/ledger", { mode: "navigate" }))).toBe("network /");
    expect(await textOf(worker.request("/assets/app-1.js"))).toBe("network /assets/app-1.js");
  });

  test("takes the page from the network whenever there is one", async () => {
    const worker = startWorker(network);
    await worker.lifecycle("install");

    expect(await textOf(worker.request("/ledger", { mode: "navigate" }))).toBe("network /ledger");
  });

  test("falls back to the stored page when the network hangs", async () => {
    let hang = false;
    const worker = startWorker((url) => hang ? new Promise(() => undefined) : network(url));
    await worker.lifecycle("install");
    hang = true;
    vi.useFakeTimers();

    const answer = worker.request("/", { mode: "navigate" });
    await vi.advanceTimersByTimeAsync(4000);
    expect(await textOf(answer)).toBe("network /");
  });

  test("leaves the cloud, the AI, and writes alone", async () => {
    const worker = startWorker(network);

    expect(worker.request("https://cloud.test/rest/v1/records")).toBeUndefined();
    expect(worker.request("/api", { method: "POST" })).toBeUndefined();
  });

  test("clears the files of earlier builds and nothing else", async () => {
    const worker = startWorker(network);
    await worker.lifecycle("install");
    await worker.lifecycle("activate");

    expect([...worker.stored.keys()]).toEqual(["someone-else", "mealledger-new"]);
  });
});

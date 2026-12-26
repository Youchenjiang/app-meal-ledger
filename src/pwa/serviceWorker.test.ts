import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";

const source = readFileSync("src/pwa/serviceWorker.js", "utf8")
  .replace("self.__APP_FILES__", '["/assets/app-1.js"]')
  .replace("self.__APP_BUILD__", '"new"');

type Listener = (event: Record<string, unknown>) => void;

/** Runs the worker against a pretend browser and returns what a page would get. */
function startWorker(network: (url: string) => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const stored = new Map<string, Map<string, Response>>([["mealledger-old", new Map([["/assets/app-1.js", pageOf("old")]])], ["someone-else", new Map()]]);
  const urlOf = (request: string | { url: string }) => typeof request === "string" ? request : new URL(request.url).pathname;
  const caches = {
    open: async (name: string) => {
      const files = stored.get(name) ?? new Map<string, Response>();
      stored.set(name, files);
      return {
        put: async (url: string, response: Response) => { files.set(url, response); },
        match: async (request: string | { url: string }) => files.get(urlOf(request))?.clone(),
      };
    },
    keys: async () => [...stored.keys()],
    delete: async (name: string) => stored.delete(name),
  };
  const fetch = vi.fn((request: string | { url: string }) => network(urlOf(request)));
  const skipWaiting = vi.fn(async () => undefined);
  const self = { location: { origin: "https://app.test" }, skipWaiting, addEventListener: (type: string, listener: Listener) => listeners.set(type, listener) };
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
  return { fetch, lifecycle, request, skipWaiting, stored };
}

const pageOf = (build: string, file = "app-1") => new Response(`<title>${build}</title><script src="/assets/${file}.js"></script>`, { headers: { "content-type": "text/html" } });
const scriptOf = (url: string) => new Response(`script ${url}`, { headers: { "content-type": "text/javascript" } });

describe("service worker", () => {
  let online = true;
  const network = async (url: string) => {
    if (!online) throw new TypeError("Failed to fetch");
    return url.startsWith("/assets/") ? scriptOf(url) : pageOf("this build");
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

    expect(await textOf(worker.request("/ledger", { mode: "navigate" }))).toContain("this build");
    expect(await textOf(worker.request("/assets/app-1.js"))).toBe("script /assets/app-1.js");
    expect(worker.skipWaiting).toHaveBeenCalled();
  });

  test("takes the page from the network whenever there is one, with its files", async () => {
    let deployed = false;
    const worker = startWorker(async (url) => deployed && !url.startsWith("/assets/") ? pageOf("next build", "app-2") : network(url));
    await worker.lifecycle("install");
    deployed = true;

    expect(await textOf(worker.request("/ledger", { mode: "navigate" }))).toContain("next build");
    online = false;
    expect(await textOf(worker.request("/assets/app-2.js"))).toBe("script /assets/app-2.js");
  });

  test("falls back to the stored page when the network hangs", async () => {
    let hang = false;
    const worker = startWorker((url) => hang ? new Promise(() => undefined) : network(url));
    await worker.lifecycle("install");
    hang = true;
    vi.useFakeTimers();

    const answer = worker.request("/", { mode: "navigate" });
    await vi.advanceTimersByTimeAsync(4000);
    expect(await textOf(answer)).toContain("this build");
  });

  test("keeps the version that works while a deploy has the new page but not its files", async () => {
    let halfway = false;
    const worker = startWorker(async (url) => halfway ? pageOf("next build", "app-2") : network(url));
    await worker.lifecycle("install");
    halfway = true;

    expect(await textOf(worker.request("/", { mode: "navigate" }))).toContain("this build");
    // The server answers a file it does not have with the page.
    expect((await worker.request("/assets/app-2.js"))?.type).toBe("error");
  });

  test("does not install half a build, or a page of another one", async () => {
    const halfway = startWorker(async () => pageOf("this build"));
    await expect(halfway.lifecycle("install")).rejects.toThrow("Not the expected file");
    expect([...halfway.stored.keys()]).not.toContain("mealledger-new");
    expect(halfway.skipWaiting).not.toHaveBeenCalled();

    const mixed = startWorker(async (url) => url === "/" ? pageOf("next build", "app-2") : scriptOf(url));
    await expect(mixed.lifecycle("install")).rejects.toThrow("another build");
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

// Lets the app open without a network. vite.config.ts writes this file to
// /sw.js at build time with the list of files that make up that build.
//
// The page itself comes from the network when there is one, so a deploy is not
// hidden behind an old copy; the stored copy is for when the network is missing
// or too slow. Files under /assets/ carry a hash in their name and never change,
// so those come from the store first.
//
// While a deploy spreads, one server can have the new page and the next one not
// yet its files. The server answers a missing file with the page itself, and a
// page taken for a stylesheet or a script leaves the app without a design, or
// blank. So nothing that is a page is ever stored or used as a file, and a new
// page is only shown once all of its files are there.
//
// Only this app's own files are stored. Requests to the cloud, the AI, and
// anything that is not a GET go straight through.
const FILES = self.__APP_FILES__;
const CACHE = `mealledger-${self.__APP_BUILD__}`;
const PAGE = "/";
const PAGE_TIMEOUT_MS = 4000;

const isPage = (response) => (response.headers.get("content-type") ?? "").includes("text/html");
const filesOf = (html) => [...new Set(html.match(/\/assets\/[\w.-]+/g) ?? [])];

// A server may say its answer varies by request header (Vary). These files are
// the same for everyone, so the stored one always fits.
async function stored(request) {
  const cache = await caches.open(CACHE);
  return cache.match(request, { ignoreVary: true });
}

async function store(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok || isPage(response) !== (url === PAGE)) throw new Error(`Not the expected file: ${url}`);
  const cache = await caches.open(CACHE);
  await cache.put(url, response);
}

// Fails as a whole when a file is missing or the page belongs to another build.
// The browser then keeps the version it has and tries again on a later visit.
async function install() {
  try {
    await Promise.all([PAGE, ...FILES].map(store));
    const page = await stored(PAGE);
    if (!filesOf(await page.text()).every((file) => FILES.includes(file))) throw new Error("The page is from another build.");
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
  // Every file of the build is part of its page, so an open page has all it needs.
  await self.skipWaiting();
}

self.addEventListener("install", (event) => event.waitUntil(install()));

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith("mealledger-") && name !== CACHE).map((name) => caches.delete(name)))),
  );
});

async function freshPage(request) {
  const response = await fetch(request);
  if (!response.ok || !isPage(response)) throw new Error("The server did not answer with the page.");
  const files = filesOf(await response.clone().text());
  await Promise.all(files.map(async (file) => (await stored(file)) ?? store(file)));
  return response;
}

async function page(request) {
  const fresh = freshPage(request);
  try {
    const slow = new Promise((resolve) => { setTimeout(resolve, PAGE_TIMEOUT_MS); }).then(() => stored(PAGE));
    // Whichever is first and usable: the network, or the stored page once the
    // network has had its chance.
    return await Promise.race([fresh, slow.then((copy) => copy ?? fresh)]);
  } catch {
    return (await stored(PAGE)) ?? fetch(request);
  }
}

async function asset(request) {
  const copy = await stored(request);
  if (copy) return copy;
  const response = await fetch(request);
  return isPage(response) ? Response.error() : response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else event.respondWith(asset(request));
});

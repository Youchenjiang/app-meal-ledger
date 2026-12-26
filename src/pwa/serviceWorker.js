// Lets the app open without a network. vite.config.ts writes this file to
// /sw.js at build time with the list of files that make up that build.
//
// The page itself always comes from the network when there is one, so a deploy
// is never hidden behind an old copy; the stored copy is only for when the
// network is missing or too slow. Files under /assets/ carry a hash in their
// name and never change, so those come from the store first.
//
// Only this app's own files are stored. Requests to the cloud, the AI, and
// anything that is not a GET go straight through.
const FILES = self.__APP_FILES__;
const CACHE = `mealledger-${self.__APP_BUILD__}`;
const PAGE = "/";
const PAGE_TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([PAGE, ...FILES])));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith("mealledger-") && name !== CACHE).map((name) => caches.delete(name)))),
  );
});

async function page(request) {
  const stored = () => caches.match(PAGE, { ignoreVary: true });
  const fresh = fetch(request);
  try {
    const slow = new Promise((resolve) => { setTimeout(resolve, PAGE_TIMEOUT_MS); }).then(stored);
    // Whichever is first and usable: the network, or the stored page once the
    // network has had its chance.
    return await Promise.race([fresh, slow.then((copy) => copy ?? fresh)]);
  } catch {
    return (await stored()) ?? Response.error();
  }
}

// A server may say its answer varies by request header (Vary). These files are
// the same for everyone, so the stored one always fits.
async function asset(request) {
  return (await caches.match(request, { ignoreVary: true })) ?? fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else event.respondWith(asset(request));
});

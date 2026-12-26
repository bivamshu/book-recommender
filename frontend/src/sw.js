// Keeps a copy of the app on the device. The build fills in the two values below.
const VERSION = __VERSION__;
const FILES = __FILES__;

const APP = `app-${VERSION}`;
const RUNTIME = "runtime-1"; // covers and PDF.js extras, kept between versions

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(APP).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name !== APP && name !== RUNTIME) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// A new version waits until the page says it's ready to reload.
self.addEventListener("message", (event) => {
  if (event.data === "update") self.skipWaiting();
});

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const found = await cache.match(request);
  if (found) return found;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/covers/") || url.pathname.startsWith("/pdfjs/")) {
    event.respondWith(cacheFirst(request, RUNTIME));
  } else if (url.pathname.startsWith("/api/") || /^\/(docs|openapi)/.test(url.pathname)) {
    return;
  } else if (request.mode === "navigate") {
    event.respondWith(cacheFirst("/", APP));
  } else if (FILES.includes(url.pathname)) {
    event.respondWith(cacheFirst(url.pathname, APP));
  }
});

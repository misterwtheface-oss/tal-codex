/*
  sw.js — Talisman Codex service worker (offline after one visit, UI-2; house scheme, cache-and-pwa.md).
  Navigations and data/data.json are network-first (fresh online, cached offline); stamped js/css (?v=) are
  cache-first. BUILD is stamped by ../tools/app/stamp_cache.py, so each deploy replaces the shell cache.
  Card art (app/art/, IDX-5) goes into its own cache that survives deploys: a picture is cached the first time it is
  seen and served offline after; its file name carries its content hash, so a cached copy is never stale.
*/
const BUILD = "24e07b09";
const SHELL = `tal-shell-${BUILD}`;
const ART = "tal-art-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const n of await caches.keys()) if (n !== SHELL && n !== ART) await caches.delete(n);
      await self.clients.claim();
    })()
  );
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return (await cache.match(request, { ignoreSearch: true })) || (await cache.match("./")) || Response.error();
  }
}

async function cacheFirst(request, name = SHELL) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const fresh = await fetch(request);
  if (fresh.ok) cache.put(request, fresh.clone());
  return fresh;
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const nav = request.mode === "navigate";
  if (url.pathname.includes("/app/art/")) e.respondWith(cacheFirst(request, ART));
  else e.respondWith(nav || url.pathname.endsWith("/data/data.json") ? networkFirst(request) : cacheFirst(request));
});

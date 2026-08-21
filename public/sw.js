// Bump the cache name whenever this file changes so activate() purges the old
// (previously cache-first) shell that served stale content.
const CACHE = "aurex-shell-v3";
const PRECACHE = ["./", "./favicon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

function cachePut(req, res) {
  if (res && res.ok && new URL(req.url).origin === self.location.origin) {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(req, copy));
  }
  return res;
}

// Always try the network first and fall back to cache only offline. This keeps
// the app content (which is server-rendered from the shared, admin-editable
// state) fresh instead of showing a stale cached shell until a later reload.
function networkFirst(req) {
  return fetch(req)
    .then((res) => cachePut(req, res))
    .catch(() => caches.match(req));
}

// Static assets can serve from cache immediately and refresh in the background.
function staleWhileRevalidate(req) {
  return caches.match(req).then((hit) => {
    const networked = fetch(req)
      .then((res) => cachePut(req, res))
      .catch(() => hit);
    return hit || networked;
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const isDocument =
    req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html");
  // The HTML shell and the dynamic manifest/icon must always reflect the latest
  // admin state, so never serve them stale from cache while online.
  const isDynamic = url.pathname === "/app-manifest" || url.pathname === "/app-icon";
  event.respondWith(isDocument || isDynamic ? networkFirst(req) : staleWhileRevalidate(req));
});

// Le Cockpit hors connexion : sa page et ses fichiers gardés à la dernière visite, rendus quand le réseau manque ou traîne. Rangé sous
// /cockpit, il ne touche à aucune autre page ; les notifications restent dans sw.js, les données (/api) ne passent jamais par ici.
const STORE = "onirique-cockpit-page", PATIENCE = 4000;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(clients.claim()));
self.addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url), page = request.mode === "navigate";
  if (request.method !== "GET" || url.origin !== location.origin || request.headers.has("range")) return;
  if (page ? url.pathname !== "/cockpit" : !url.pathname.startsWith("/assets/")) return;
  const key = page ? "/cockpit" : request.url;
  event.respondWith((async () => {
    const cache = await caches.open(STORE), kept = await cache.match(key);
    const fresh = fetch(request).then(async (response) => {
      if (response.status === 200) await cache.put(key, response.clone()).catch(() => {});
      return response;
    });
    if (!kept) return fresh;
    event.waitUntil(fresh.catch(() => {}));
    // Un serveur en travaux (5xx) ou un réseau trop lent : la page gardée.
    return Promise.race([fresh.then((r) => (r.status >= 500 ? kept : r), () => kept), new Promise((done) => setTimeout(done, PATIENCE, kept))]);
  })());
});

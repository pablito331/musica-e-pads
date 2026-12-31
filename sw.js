/* Músicas e Pads — guarda o app no aparelho para abrir sem internet.
   Músicas, presets e áudios baixados ficam guardados pelo próprio app. */
const CACHE = "musicas-e-pads-v22";
const SHELL = ["./", "index.html", "pwa-bridge.js", "link-import.js", "escalas-send.js", "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => fetch(u,{cache:"reload"}).then((r)=>{if(!r.ok)throw new Error(u);return c.put(u,r)})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin !== location.origin) return; // biblioteca: direto, sem guardar aqui
  if (url.pathname.endsWith("catalog.json") || url.pathname.endsWith("songs/index.json")) {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  const shell = e.request.mode === "navigate" || /\.(?:html|js|webmanifest)$/.test(url.pathname);
  if (shell) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request.mode === "navigate" ? "index.html" : e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match("index.html"))));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) =>
    hit || fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match("index.html"))
  ));
});

const prefix = "expeditie-retrovolt-";
const cacheName = prefix + "2b1d36d80c1c74ed";
const files = [
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.webmanifest",
  "./engine.js",
  "./assets/bert.png",
  "./assets/central.wav",
  "./assets/depth.wav",
  "./assets/foeke.png",
  "./assets/freek.png",
  "./assets/fx-error.wav",
  "./assets/fx-find.wav",
  "./assets/fx-pulse.wav",
  "./assets/fx-relay.wav",
  "./assets/fx-save.wav",
  "./assets/fx-switch.wav",
  "./assets/fx-victory.wav",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/jonathan.png",
  "./assets/michiel.png",
  "./assets/myron.png",
  "./assets/redgi.png",
  "./assets/rodrick.png",
  "./assets/theme.wav",
  "./assets/tommy.png"
];
const base = self.registration.scope;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(file => new Request(new URL(file, base), { cache: "reload" })))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data?.type === "ACTIVATE") event.waitUntil(self.skipWaiting());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(base)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (request.mode === "navigate") {
      return await cache.match(new URL("./index.html", base)) || fetch(request);
    }
    return await cache.match(request) || fetch(request);
  })());
});

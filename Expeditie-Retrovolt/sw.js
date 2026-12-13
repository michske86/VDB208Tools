const prefix = "expeditie-retrovolt-";
const cacheName = prefix + "1f37ccf7bdc28825";
const files = [
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.webmanifest",
  "./engine.js",
  "./assets/bert.png",
  "./assets/central.wav",
  "./assets/depth.wav",
  "./assets/diest-gesloten.png",
  "./assets/diest-open.png",
  "./assets/foeke.png",
  "./assets/freek.png",
  "./assets/fx-brush.wav",
  "./assets/fx-coil.wav",
  "./assets/fx-dish.wav",
  "./assets/fx-error.wav",
  "./assets/fx-find.wav",
  "./assets/fx-fuse.wav",
  "./assets/fx-ice.wav",
  "./assets/fx-lock.wav",
  "./assets/fx-pulse.wav",
  "./assets/fx-record.wav",
  "./assets/fx-relay.wav",
  "./assets/fx-save.wav",
  "./assets/fx-scanner.wav",
  "./assets/fx-solder.wav",
  "./assets/fx-switch.wav",
  "./assets/fx-tape.wav",
  "./assets/fx-victory.wav",
  "./assets/fx-water.wav",
  "./assets/fx-wind.wav",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/jonathan.png",
  "./assets/michiel.png",
  "./assets/myron.png",
  "./assets/redgi.png",
  "./assets/rodrick.png",
  "./assets/route-00.wav",
  "./assets/route-01.wav",
  "./assets/route-02.wav",
  "./assets/route-03.wav",
  "./assets/route-04.wav",
  "./assets/route-05.wav",
  "./assets/route-06.wav",
  "./assets/route-07.wav",
  "./assets/route-08.wav",
  "./assets/route-09.wav",
  "./assets/route-10.wav",
  "./assets/route-11.wav",
  "./assets/sabrina.png",
  "./assets/theme.wav",
  "./assets/tommy.png",
  "./assets/vista-00.png",
  "./assets/vista-01.png",
  "./assets/vista-02.png",
  "./assets/vista-03.png",
  "./assets/vista-04.png",
  "./assets/vista-05.png",
  "./assets/vista-06.png",
  "./assets/vista-07.png",
  "./assets/vista-08.png",
  "./assets/vista-09.png",
  "./assets/vista-10.png",
  "./assets/vista-11.png"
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

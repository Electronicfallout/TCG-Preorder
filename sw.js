// Offline-Unterstützung: App-Dateien zwischenspeichern. Dropbox-Aufrufe werden nie zwischengespeichert.
const VERSION = 'vb-v406';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'planer.html', 'css/planer.css', 'js/planer.js', 'js/planer-kern.js', 'js/planer-hilfe.js', 'js/planer-wa.js', 'js/planer-etron.js', 'js/planer-woche.js', 'js/app.js', 'js/storage.js', 'js/store.js', 'js/pkce.js', 'js/version.js', 'js/webkat.js', 'js/verkauf.js', 'js/kosten.js', 'js/monat.js', 'js/abholung.js', 'js/cardmarket.js', 'js/cmdel.js', 'js/cmunl.js', 'js/stockcore.js', 'js/stockauto.js', 'js/stockana.js', 'js/tcgpreise.js', 'js/stockworker.js', 'js/etkunden.js', 'js/namen.js', 'js/webshop.js', 'js/webshopaus.js', 'js/ampel.js', 'js/bestell.js', 'js/asmkorb.js', 'js/cgkorb.js', 'js/tcg.js', 'js/suchwort.js', 'js/artikel.js', 'js/gwkern.js', 'js/gwwoche.js', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' })).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});

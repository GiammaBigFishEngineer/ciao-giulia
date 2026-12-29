// Tiene una copia dell'app sul dispositivo. Con internet usa sempre la versione
// più recente; senza, usa la copia. I libri non passano di qui: sono in IndexedDB.
const COPIA = "audiolibro-1";
const FILE = ["./", "stile.css", "app.js", "estrai.js", "voce.js", "archivio.js", "icona.svg", "icona-180.png",
  "manifest.webmanifest", "pdfjs/pdf.min.js", "pdfjs/pdf.worker.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(COPIA).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((nomi) => Promise.all(nomi.filter((n) => n.startsWith("audiolibro-") && n !== COPIA).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) {
      const doppia = r.clone();
      e.waitUntil(caches.open(COPIA).then((c) => c.put(e.request, doppia)));
    }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});

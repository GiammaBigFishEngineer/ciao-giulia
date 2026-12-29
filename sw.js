// Tiene una copia dell'app sul dispositivo. Con internet usa sempre la versione
// più recente; senza, usa la copia. I libri non passano di qui: sono in IndexedDB.
const COPIA = "audiolibro-2";
const FILE = ["./", "stile.css", "app.js", "estrai.js", "voce.js", "neurale.js", "sintesi.js", "numeri.js", "archivio.js",
  "icona.svg", "icona-180.png", "manifest.webmanifest", "pdfjs/pdf.min.js", "pdfjs/pdf.worker.min.js",
  "ort/ort.wasm.min.mjs", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.wasm"];
const LIBRERIE = /\/(ort|pdfjs)\//;      // non cambiano finché non cambia il nome della copia

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(COPIA).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((nomi) => Promise.all(nomi.filter((n) => n.startsWith("audiolibro-") && n !== COPIA).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// Con queste intestazioni il browser permette di calcolare la voce su più processori.
function isolata(r) {
  if (!r || r.type === "opaque" || r.status === 0) return r;
  const h = new Headers(r.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

async function rispondi(e) {
  const copia = await caches.open(COPIA);
  const inCopia = () => copia.match(e.request, { ignoreSearch: true });
  if (LIBRERIE.test(e.request.url)) {
    const r = await inCopia();
    if (r) return isolata(r);
  }
  try {
    const r = await fetch(e.request);
    if (r.status === 200) e.waitUntil(copia.put(e.request, r.clone()));
    return isolata(r);
  } catch {
    return isolata(await inCopia()) || Response.error();
  }
}
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(rispondi(e));
});

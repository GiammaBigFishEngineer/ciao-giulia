// I libri stanno in IndexedDB, dentro il browser. Se non si può (per esempio in
// navigazione privata) restano in memoria finché la pagina è aperta.

const inMemoria = new Map();
export let duraturo = true;

const apertura = new Promise((bene, male) => {
  const r = indexedDB.open("audiolibro", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("libri", { keyPath: "id" });
  r.onsuccess = () => bene(r.result);
  r.onerror = () => male(r.error);
  r.onblocked = () => male(new Error("bloccato"));
}).catch(() => { duraturo = false; return null; });

async function usa(modo, fai, riserva) {
  const db = await apertura;
  if (!db) return riserva();
  return new Promise((bene, male) => {
    const t = db.transaction("libri", modo);
    const r = fai(t.objectStore("libri"));
    t.oncomplete = () => bene(r.result);
    t.onerror = t.onabort = () => male(t.error);
  });
}

export async function tuttiILibri() {
  const salvati = await usa("readonly", (s) => s.getAll(), () => []);
  return [...salvati, ...inMemoria.values()].sort((a, b) => a.aggiunto - b.aggiunto);
}
export const prendi = async (id) => inMemoria.get(id) || usa("readonly", (s) => s.get(id), () => undefined);
export async function metti(libro) {
  const riserva = () => { duraturo = false; inMemoria.set(libro.id, libro); };
  try {
    await usa("readwrite", (s) => s.put(libro), riserva);
    navigator.storage?.persist?.().catch(() => {});
  } catch { riserva(); }
}
export async function cancella(id) {
  inMemoria.delete(id);
  await usa("readwrite", (s) => s.delete(id), () => {});
}

// Piccole preferenze e segnalibri.
const provvisorie = new Map();
export const ricorda = {
  leggi(k) { try { return localStorage.getItem(k) ?? provvisorie.get(k) ?? null; } catch { return provvisorie.get(k) ?? null; } },
  scrivi(k, v) { provvisorie.set(k, String(v)); try { localStorage.setItem(k, v); } catch { /* resta in memoria */ } },
  togli(k) { provvisorie.delete(k); try { localStorage.removeItem(k); } catch { /* niente da fare */ } },
};

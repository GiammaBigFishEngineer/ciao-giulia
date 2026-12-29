// Le voci naturali: scarica Supertonic 3 una volta, poi legge sul dispositivo.
// Ha la stessa interfaccia di voce.js (parla, zitta), ma suona veri file audio.
import { frasi } from "./estrai.js";
import { numeriInLettere } from "./numeri.js";

const HF = "https://huggingface.co/";
const RETE = `${HF}csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/`;
const STILI = `${HF}Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/`;
const FILE = {
  duration_predictor: [`${RETE}duration_predictor.int8.onnx`, 3700147],
  text_encoder: [`${RETE}text_encoder.int8.onnx`, 36416150],
  vector_estimator: [`${RETE}vector_estimator.int8.onnx`, 78400833],
  vocoder: [`${RETE}vocoder.int8.onnx`, 25991073],
  indice: [`${STILI}onnx/unicode_indexer.json`, 277676],
  misure: [`${STILI}onnx/tts.json`, 8253],
  F1: [`${STILI}voice_styles/F1.json`, 292046],
  F2: [`${STILI}voice_styles/F2.json`, 292423],
  F3: [`${STILI}voice_styles/F3.json`, 290794],
  F4: [`${STILI}voice_styles/F4.json`, 291808],
  F5: [`${STILI}voice_styles/F5.json`, 291479],
};
const RETI = ["vector_estimator", "text_encoder", "vocoder", "duration_predictor"];   // prima la più grande
const PESO = Object.values(FILE).reduce((s, [, n]) => s + n, 0);
export const MEGA = Math.round(PESO / 1e6);
const DISPENSA = "voce-supertonic3-2";
const BLOCCO = 8 * 1024 * 1024;  // i file grandi si salvano a blocchi, per non riempire la memoria
const LINGUE = ["it", "en", "fr", "es", "de"];

export const VOCI = [["F5", "Giada"], ["F1", "Sofia"], ["F2", "Chiara"], ["F3", "Elena"], ["F4", "Bianca"]]
  .map(([stile, nome]) => ({ id: `naturale-${stile}`, stile, nome }));
export const eNaturale = (id) => VOCI.some((v) => v.id === id);
export const sa = (lingua) => LINGUE.includes(lingua);
export const possibile = typeof WebAssembly === "object" && "Worker" in window && "caches" in window;

// ------------------------------------------------------------- scaricamento

export async function scaricata() {
  if (!possibile) return false;
  try {
    const dispensa = await caches.open(DISPENSA);
    const presenti = new Set((await dispensa.keys()).map((r) => r.url));
    return Object.values(FILE).every(([url]) => presenti.has(`${url}?completo`));
  } catch { return false; }
}

let scaricamento = null;
export function scarica(avanza) {
  scaricamento ||= (async () => {
    const dispensa = await caches.open(DISPENSA);
    navigator.storage?.persist?.().catch(() => {});
    caches.delete("voce-supertonic3-1").catch(() => {});
    let presi = 0;
    for (const [url, peso] of Object.values(FILE)) {
      if (await dispensa.match(`${url}?completo`)) { presi += peso; avanza(presi / PESO); continue; }
      const r = await fetch(url);
      if (!r.ok) throw new Error(`Risposta ${r.status}`);
      let blocco = new Uint8Array(Math.min(BLOCCO, peso)), pieno = 0, letti = 0, quanti = 0;
      const salva = async () => {
        if (pieno) await dispensa.put(`${url}?blocco=${quanti++}`, new Response(blocco.slice(0, pieno)));
        pieno = 0;
      };
      for (const lettore = r.body.getReader(); ;) {
        const { done, value } = await lettore.read();
        if (done) break;
        for (let da = 0; da < value.length;) {
          const n = Math.min(value.length - da, blocco.length - pieno);
          blocco.set(value.subarray(da, da + n), pieno);
          da += n;
          pieno += n;
          if (pieno === blocco.length) await salva();
        }
        letti += value.length;
        avanza((presi + letti) / PESO);
      }
      if (letti !== peso) throw new Error("File incompleto");
      await salva();
      await dispensa.put(`${url}?completo`, new Response(String(quanti)));
      presi += peso;
    }
  })().finally(() => { scaricamento = null; });
  return scaricamento;
}

// ------------------------------------------------------------------ calcolo

let operaio = null, pronta = null, numero = 0;
const attese = new Map();
const chiedi = (messaggio, trasferisci = []) => new Promise((bene, male) => {
  const id = ++numero;
  attese.set(id, { bene, male });
  operaio.postMessage({ ...messaggio, id }, trasferisci);
});

function prepara() {
  pronta ||= (async () => {
    operaio = new Worker(new URL("./sintesi.js", import.meta.url), { type: "module" });
    operaio.onmessage = ({ data }) => {
      const a = attese.get(data.id);
      attese.delete(data.id);
      if (data.errore) a?.male(new Error(data.errore)); else a?.bene(data);
    };
    operaio.onerror = (e) => {
      for (const a of attese.values()) a.male(new Error(e.message || "Il calcolo si è fermato"));
      attese.clear();
    };
    const dispensa = await caches.open(DISPENSA);
    const prendi = async (nome) => {
      const [url, peso] = FILE[nome];
      const tutto = new Uint8Array(peso);
      const quanti = Number(await (await dispensa.match(`${url}?completo`)).text());
      for (let i = 0, dove = 0; i < quanti; i++) {
        const b = new Uint8Array(await (await dispensa.match(`${url}?blocco=${i}`)).arrayBuffer());
        tutto.set(b, dove);
        dove += b.length;
      }
      return tutto.buffer;
    };
    const tabella = async (nome) => JSON.parse(new TextDecoder().decode(await prendi(nome)));
    for (const nome of RETI) {
      const dati = await prendi(nome);
      await chiedi({ tipo: "prepara", nome, dati }, [dati]);
    }
    await chiedi({ tipo: "tabelle", indice: await tabella("indice"), misure: await tabella("misure") });
    for (const { stile } of VOCI) await chiedi({ tipo: "stile", voce: stile, dati: await tabella(stile) });
  })().catch((e) => { smonta(); throw e; });
  return pronta;
}

function smonta() {
  operaio?.terminate();
  operaio = null;
  pronta = null;
  attese.clear();
  coda.length = 0;
}

// I brani si calcolano a pezzi di una o due frasi, così il primo suono arriva presto.
const PEZZO = 200, PRIMO = 90;
function spezza(testo) {
  const pezzi = [];
  let inizio = 0, attuale = "";
  const chiudi = () => { if (attuale) { pezzi.push({ testo: attuale, inizio }); inizio += attuale.length + 1; attuale = ""; } };
  for (let frase of frasi(testo)) {
    if (attuale && attuale.length + frase.length > (pezzi.length ? PEZZO : PRIMO)) chiudi();
    while (frase.length > PEZZO * 1.6) {
      const t = frase.slice(0, PEZZO);
      const taglio = Math.max(t.lastIndexOf(", "), t.lastIndexOf("; "), t.lastIndexOf(": "));
      const dove = taglio > 60 ? taglio + 1 : Math.max(t.lastIndexOf(" "), 60);
      attuale = frase.slice(0, dove).trim();
      chiudi();
      frase = frase.slice(dove).trim();
    }
    attuale = attuale ? `${attuale} ${frase}` : frase;
  }
  chiudi();
  return pezzi;
}

// Se tutto è maiuscolo, minuscolo: la voce lo legge con più naturalezza.
function daPronunciare(testo, lingua) {
  const lettere = testo.match(/\p{L}/gu) || [];
  let t = testo;
  if (lettere.length > 8 && lettere.filter((c) => /\p{Lu}/u.test(c)).length > lettere.length * 0.7) t = t.toLowerCase();
  return lingua === "it" ? numeriInLettere(t) : t;
}

const PASSI_BUONI = 8, PASSI_SVELTI = 5;
let passi = PASSI_BUONI;
let velocitaAttuale = 1;
const pronti = new Map();        // chiave -> indirizzo dell'audio
const coda = [];
let inCorso = null;

async function lavora() {
  if (inCorso || !coda.length) return;
  const c = inCorso = coda.shift();
  try {
    await prepara();
    const prima = performance.now();
    const { wav } = await chiedi({ tipo: "leggi", testo: c.testo, lingua: c.lingua, voce: c.stile, pausa: c.pausa, passi });
    const secondi = (wav.byteLength - 44) / 2 / new DataView(wav).getUint32(24, true);
    // Se il dispositivo fatica a stare al passo, meno passaggi: meglio che avere pause.
    if (secondi > 3 && ((performance.now() - prima) / 1000 / secondi) * velocitaAttuale > 0.75) passi = PASSI_SVELTI;
    const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    pronti.set(c.chiave, url);
    for (const [k, vecchio] of pronti) {
      if (pronti.size <= 20) break;
      if (vecchio === suonando) continue;
      URL.revokeObjectURL(vecchio);
      pronti.delete(k);
    }
    c.bene(url);
  } catch (e) {
    c.male(e);
  } finally {
    inCorso = null;
    lavora();
  }
}

function lavoriPer(testo, stile, lingua) {
  const pezzi = spezza(testo);
  return pezzi.map((p, i) => ({
    ...p, stile, lingua, chiave: `${stile}|${lingua}|${p.testo}`, testo: daPronunciare(p.testo, lingua),
    lungo: p.testo.length, pausa: i === pezzi.length - 1 ? 0.45 : 0.2,
  }));
}

function ottieni(lavoro, urgente) {
  if (pronti.has(lavoro.chiave)) return Promise.resolve(pronti.get(lavoro.chiave));
  if (inCorso?.chiave === lavoro.chiave) return inCorso.promessa;
  let c = coda.find((x) => x.chiave === lavoro.chiave);
  if (!c) {
    c = { ...lavoro };
    c.promessa = new Promise((bene, male) => { c.bene = bene; c.male = male; });
    c.promessa.catch(() => {});
    coda.push(c);
  }
  if (urgente) { coda.splice(coda.indexOf(c), 1); coda.unshift(c); }
  lavora();
  return c.promessa;
}

// ------------------------------------------------------------------ ascolto

const audio = new Audio();
audio.preload = "auto";
audio.preservesPitch = true;
// Un attimo di silenzio: si suona al tocco, perché dopo Safari lasci partire la voce.
const SILENZIO = (() => {
  const v = new DataView(new ArrayBuffer(44 + 8000));
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + 8000, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, 8000, true);
  return URL.createObjectURL(new Blob([v.buffer], { type: "audio/wav" }));
})();

let turno = 0, suonando = null;
let attivo = null;               // { testo, stile, i, tempo }: dove siamo
let sospeso = null;

function suona(url, daSecondo, silenzio = false) {
  suonando = url;
  audio.loop = silenzio;
  audio.src = url;
  audio.defaultPlaybackRate = audio.playbackRate = silenzio ? 1 : velocitaAttuale;
  if (daSecondo) audio.currentTime = daSecondo;
  return audio.play();
}

export async function parla(testo, { punto = 0, voce, lingua, velocita, parte, avanza, fine, errore }) {
  zitta();
  const mio = ++turno;
  const stile = VOCI.find((v) => v.id === voce).stile;
  velocitaAttuale = velocita;
  const lavori = lavoriPer(testo, stile, lingua);
  let i = 0, tempo = 0;
  if (punto > 0) {
    i = Math.max(0, lavori.findLastIndex((l) => l.inizio <= punto));
    if (sospeso?.testo === testo && sospeso.stile === stile && sospeso.i === i) tempo = sospeso.tempo;
  }
  coda.length = 0;               // quello che era in programma prima non serve più
  try {
    for (; i < lavori.length; i++, tempo = 0) {
      const l = lavori[i];
      attivo = { testo, stile, i, tempo };
      if (!pronti.has(l.chiave)) await Promise.race([suona(SILENZIO, 0, true), new Promise((r) => setTimeout(r, 300))]);
      if (mio !== turno) return;
      const promessa = ottieni(l, true);
      lavori.slice(i + 1).forEach((x) => ottieni(x, false).catch(() => {}));
      const url = await promessa;
      if (mio !== turno) return;
      const finito = new Promise((bene, male) => {
        audio.onended = bene;
        audio.onerror = () => male(new Error("audio"));
        audio.ontimeupdate = () => {
          if (mio !== turno || suonando !== url) return;
          attivo.tempo = audio.currentTime;
          avanza(l.inizio + Math.max(1, Math.floor(((audio.currentTime / audio.duration) || 0) * l.lungo)));
        };
      });
      finito.catch(() => {});
      await suona(url, tempo);
      if (mio !== turno) return;
      parte();
      await finito;
      if (mio !== turno) return;
    }
    attivo = null;
    fine();
  } catch (e) {
    if (mio !== turno || e.name === "AbortError") return;
    console.error(e);
    zitta();
    errore(e.name === "NotAllowedError" ? "not-allowed" : "naturale");
  }
}

// Calcola in anticipo i brani che verranno, mentre si ascolta.
export function anticipa(testi, voce, lingua) {
  const stile = VOCI.find((v) => v.id === voce).stile;
  for (const t of testi) for (const l of lavoriPer(t, stile, lingua)) ottieni(l, false).catch(() => {});
}

export function zitta() {
  turno++;
  if (attivo) sospeso = attivo;
  attivo = null;
  audio.onended = audio.onerror = audio.ontimeupdate = null;
  audio.pause();
}

export const ferma = () => audio.paused;
export const cambiaVelocita = (v) => { velocitaAttuale = v; if (!audio.loop) audio.defaultPlaybackRate = audio.playbackRate = v; };

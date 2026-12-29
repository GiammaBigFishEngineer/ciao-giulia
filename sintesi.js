// Worker: la voce neurale Supertonic 3, calcolata sul dispositivo.
// Riceve un testo e restituisce un file WAV. Nessun testo lascia l'iPad:
// da internet arrivano solo i file della voce, una volta.
import * as ort from "./ort/ort.wasm.min.mjs";

// Più processori insieme, dove il browser lo permette (serve la pagina "isolata": vedi sw.js).
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;
ort.env.wasm.wasmPaths = new URL("./ort/", import.meta.url).href;


const RITMO = 1.0;
const sessioni = {};
let indice = null, misure = null;
const stili = new Map();

const tensore = (tipo, dati, forma) => new ort.Tensor(tipo, dati, forma);

// Una rete alla volta, senza scorte di memoria: su iPad Safari chiude le pagine troppo pesanti.
const OPZIONI = { executionProviders: ["wasm"], graphOptimizationLevel: "all", enableCpuMemArena: false, enableMemPattern: false };
async function prepara({ nome, dati }) {
  sessioni[nome] = await ort.InferenceSession.create(new Uint8Array(dati), OPZIONI);
}

function registraStile(nome, dati) {
  const uno = (s) => tensore("float32", Float32Array.from(s.data.flat(Infinity)), s.dims);
  stili.set(nome, { ttl: uno(dati.style_ttl), dp: uno(dati.style_dp) });
}

function codifica(testo, lingua) {
  let t = testo.normalize("NFKD")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[–‑—]/g, "-").replace(/[“”«»„]/g, '"').replace(/[‘’´`]/g, "'")
    .replace(/[_[\]|/#→←<>\\]/g, " ")
    .replace(/\s+([,.!?;:])/g, "$1").replace(/\s+/g, " ").trim();
  if (!/[.!?;:,'")}…]$/.test(t)) t += ".";
  t = `<${lingua}>${t}</${lingua}>`;
  return BigInt64Array.from([...Array(t.length).keys()], (j) => BigInt(indice[t.charCodeAt(j)] ?? -1));
}

function rumore(quanti) {
  const r = new Float32Array(quanti);
  for (let i = 0; i < quanti; i++) {
    r[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
  }
  return r;
}

// Più passi: voce più pulita, ma più lenta da calcolare.
async function sintetizza(testo, lingua, voce, passi) {
  const stile = stili.get(voce);
  const ids = codifica(testo, lingua);
  const text_ids = tensore("int64", ids, [1, ids.length]);
  const text_mask = tensore("float32", new Float32Array(ids.length).fill(1), [1, 1, ids.length]);
  const { duration } = await sessioni.duration_predictor.run({ text_ids, style_dp: stile.dp, text_mask });
  const campioni = Math.floor((duration.data[0] / RITMO) * misure.ae.sample_rate);
  const { text_emb } = await sessioni.text_encoder.run({ text_ids, style_ttl: stile.ttl, text_mask });

  const blocco = misure.ae.base_chunk_size * misure.ttl.chunk_compress_factor;
  const canali = misure.ttl.latent_dim * misure.ttl.chunk_compress_factor;
  const lunghezza = Math.ceil(campioni / blocco);
  const latent_mask = tensore("float32", new Float32Array(lunghezza).fill(1), [1, 1, lunghezza]);
  const total_step = tensore("float32", Float32Array.of(passi), [1]);
  let latente = tensore("float32", rumore(canali * lunghezza), [1, canali, lunghezza]);
  for (let passo = 0; passo < passi; passo++) {
    const uscita = await sessioni.vector_estimator.run({
      noisy_latent: latente, text_emb, style_ttl: stile.ttl, latent_mask, text_mask,
      current_step: tensore("float32", Float32Array.of(passo), [1]), total_step,
    });
    latente = tensore("float32", uscita.denoised_latent.data, [1, canali, lunghezza]);
  }
  const { wav_tts } = await sessioni.vocoder.run({ latent: latente });
  return wav_tts.data.subarray(0, campioni);
}

function inWav(onda, frequenza, pausa) {
  const totale = onda.length + Math.round(pausa * frequenza);
  const v = new DataView(new ArrayBuffer(44 + totale * 2));
  const scritta = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  scritta(0, "RIFF"); v.setUint32(4, 36 + totale * 2, true); scritta(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, frequenza, true); v.setUint32(28, frequenza * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  scritta(36, "data"); v.setUint32(40, totale * 2, true);
  for (let i = 0; i < onda.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, onda[i])) * 32767, true);
  return v.buffer;
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.tipo === "prepara") {
      await prepara(m);
      postMessage({ id: m.id });
    } else if (m.tipo === "tabelle") {
      ({ indice, misure } = m);
      postMessage({ id: m.id });
    } else if (m.tipo === "stile") {
      registraStile(m.voce, m.dati);
      postMessage({ id: m.id });
    } else {
      const onda = await sintetizza(m.testo, m.lingua, m.voce, m.passi);
      const wav = inWav(onda, misure.ae.sample_rate, m.pausa);
      postMessage({ id: m.id, wav }, [wav]);
    }
  } catch (e) {
    postMessage({ id: m.id, errore: String(e?.message || e) });
  }
};

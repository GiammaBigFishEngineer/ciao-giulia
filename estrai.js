// Trasforma un PDF in un testo adatto all'ascolto, tutto dentro il browser.
// È la stessa logica di estrai.py: se cambi una regola qui, cambiala anche là.

const LUNGHEZZA_BRANO = 450;      // caratteri: circa mezzo minuto di lettura
const PARAGRAFO_MASSIMO = 2500;   // oltre, si va a capo alla prima frase finita
const LUNGHEZZA_PARTE = 12000;    // se il libro non ha capitoli, circa un quarto d'ora

export class PdfNonLeggibile extends Error {}   // il messaggio è scritto per chi usa l'app

const ORDINALI = "prim[oa]|second[oa]|terz[oa]|quart[oa]|quint[oa]|sest[oa]|settim[oa]|ottav[oa]|non[oa]|decim[oa]|" +
  "one|two|three|four|five|six|seven|eight|nine|ten";
const CAPITOLO = new RegExp(
  "^(?:(?:(?:capitolo|chapter|chapitre|cap[ií]tulo|kapitel|parte|part|partie|libro|book)\\s+|cap\\.\\s*)" +
  `(?:\\d{1,3}|[ivxlcdm]+|${ORDINALI})(?![\\p{L}\\p{N}_])` +
  "|(?:prologo|epilogo|introduzione|prefazione|premessa|postfazione|conclusioni?|ringraziamenti|" +
  "prologue|epilogue|introduction|preface|foreword|conclusion)\\s*$)", "iu");
const NUMERO_PAGINA = /^[^\p{L}\p{N}]*(?:(?:pagina|pag\.?|page|p\.)\s*)?(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*(?:\/|di|of|de)\s*\d{1,4})?[^\p{L}\p{N}]*$/iu;
const RIGA_INDICE = /(?:\.\s?){4,}\s*\d{1,4}\s*$|…{2,}\s*\d{1,4}\s*$/;
const FINE_FRASE = /[.!?…:;]["'»”’)\]]*$/;
const NOTA = /^(?:\d{1,3}|[*†‡]+)[.)\s]?\s*\S/;
const LEGATURE = { "ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl", "\u200b": "", "\ufeff": "" };
const haParole = (t) => /[\p{L}\p{N}]/u.test(t);
const minuscola = (t) => /^\p{Ll}/u.test(t);

// -------------------------------------------------------------- lettura righe

function righePagina(contenuto, vista, numero) {
  const grezze = [];
  const [a, b, c, d, e, f] = vista.transform;
  for (const pezzo of contenuto.items) {
    if (!pezzo.str) continue;
    const t = pezzo.transform;
    const dirX = a * t[0] + c * t[1], dirY = b * t[0] + d * t[1];
    const corpo = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]);
    if (Math.abs(dirY) > 0.2 * Math.hypot(dirX, dirY)) continue;    // testo ruotato: filigrane, margini
    const x0 = a * t[4] + c * t[5] + e, base = b * t[4] + d * t[5] + f;
    const span = { testo: pezzo.str, corpo, x0, x1: x0 + pezzo.width, base, pieno: pezzo.str.trim() !== "" };
    const riga = grezze[grezze.length - 1];
    if (!span.pieno) {
      if (riga) riga.spazio = true;
      continue;
    }
    const alto = riga && Math.max(riga.corpo, corpo);
    const salto = riga && span.x0 - riga.x1;
    if (riga && Math.abs(riga.base - base) < 0.5 * alto && salto > -0.5 * alto && salto < 40) {
      const stacca = salto > 0.15 * alto || (riga.spazio && salto > 0.02 * alto);
      riga.spans.push({ ...span, testo: (stacca ? " " : "") + span.testo });
      riga.x1 = Math.max(riga.x1, span.x1);
      if (corpo > riga.corpo) { riga.corpo = corpo; riga.base = base; }
      riga.spazio = false;
    } else {
      grezze.push({ spans: [span], corpo, base, x0, x1: span.x1, spazio: false });
    }
  }

  const righe = [];
  for (const g of grezze) {
    let testo = "", peso = 0, somma = 0, nota = false;
    for (const s of g.spans) {
      const pulito = s.testo.trim();
      const richiamo = g.spans.length > 1 && /^[\d*†‡,\s]{1,5}$/.test(pulito) && s.corpo < g.corpo * 0.75;
      if (richiamo) {                                   // numeretto di una nota
        nota ||= !testo.trim();
        continue;
      }
      testo += s.testo;
      peso += pulito.length;
      somma += s.corpo * pulito.length;
    }
    testo = testo.replace(/[ﬁﬂﬀﬃﬄ\u200b\ufeff]/g, (l) => LEGATURE[l]).replace(/\s+/g, " ").trim();
    if (!testo) continue;
    righe.push({
      testo, nota, corpo: somma / Math.max(peso, 1), x0: g.x0, x1: g.x1,
      y0: g.base - g.corpo * 0.95, y1: g.base + g.corpo * 0.25, pagina: numero, alto: vista.height,
    });
  }
  for (const r of righe) {
    r.margine = Math.max(...righe.filter((q) => Math.abs(q.x0 - r.x0) < 45).map((q) => q.x1));
  }
  return righe;
}

function corpoPrincipale(righe) {
  const conta = new Map();
  for (const r of righe) {
    const k = Math.round(r.corpo * 2) / 2;
    conta.set(k, (conta.get(k) || 0) + r.testo.length);
  }
  return [...conta].sort((x, y) => y[1] - x[1])[0][0];
}

const zona = (r) => (r.y1 < r.alto * 0.12 ? "alto" : r.y0 > r.alto * 0.88 ? "basso" : null);

// Scarta intestazioni, numeri di pagina, note e pagine di indice.
function senzaContorno(pagine, corpo) {
  const chiave = (r) => {
    const t = r.testo.toLowerCase();
    return zona(r) + "|" + (CAPITOLO.test(r.testo) ? t : t.replace(/\d+/g, "#"));
  };
  const ripetute = new Map();
  for (const righe of pagine) {
    for (const k of new Set(righe.filter(zona).map(chiave))) ripetute.set(k, (ripetute.get(k) || 0) + 1);
  }
  const viste = new Set();
  return pagine.map((righe) => {
    if (righe.filter((r) => RIGA_INDICE.test(r.testo)).length >= 3) return [];
    const tenute = [];
    let inNota = false;
    for (const r of righe) {
      const z = zona(r), grande = r.corpo > corpo * 1.15;
      if (z && NUMERO_PAGINA.test(r.testo) && !grande) continue;
      if (z && !grande && ripetute.get(chiave(r)) >= 3) {
        // Un "Capitolo 1" ripetuto in cima alle pagine vale una volta sola.
        if (!CAPITOLO.test(r.testo) || viste.has(chiave(r))) continue;
        viste.add(chiave(r));
      }
      const piccola = r.corpo < corpo * 0.9 && r.y0 > r.alto * 0.5;
      if (piccola && (inNota || r.nota || NOTA.test(r.testo))) { inNota = true; continue; }
      inNota = false;
      if (!RIGA_INDICE.test(r.testo)) tenute.push(r);
    }
    return tenute;
  });
}

// ----------------------------------------------------- ricucitura dei paragrafi

function eTitolo(r, corpo) {
  if (r.testo.length > 120 || !haParole(r.testo)) return false;
  if (r.corpo >= corpo * 1.18) return true;
  return CAPITOLO.test(r.testo) && r.testo.length <= 80 && !/[.,;]$/.test(r.testo);
}

// "Capitolo 3" da solo: la riga dopo è il titolo, non la sua continuazione.
function soloNumero(testo) {
  const m = testo.match(CAPITOLO);
  return Boolean(m) && !haParole(testo.slice(m[0].length));
}

function nuovoParagrafo(prec, r) {
  const interlinea = r.y0 - prec.y1, altezza = prec.y1 - prec.y0;
  const stessaColonna = prec.pagina === r.pagina && r.y0 > prec.y0;
  if (!FINE_FRASE.test(prec.testo)) return stessaColonna && interlinea > altezza * 1.2 && !minuscola(r.testo);
  if (stessaColonna && interlinea > altezza * 0.7) return true;
  if (stessaColonna && r.x0 - prec.x0 > 5 && r.x0 - prec.x0 < 45) return true;    // rientro della prima riga
  if ("«“—–•".includes(r.testo[0])) return true;                                 // dialoghi ed elenchi
  return prec.margine - prec.x1 > Math.max(prec.margine - prec.x0, 1) * 0.12;    // ultima riga corta
}

function unisci(testo, seguito, vocabolario, composti) {
  if (testo.endsWith("\u00ad")) return testo.slice(0, -1) + seguito;
  const m = testo.slice(-60).match(/([\p{L}\p{N}_]+)[-‐]$/u);
  if (m && minuscola(seguito)) {
    const dopo = seguito.match(/^[\p{L}\p{N}_]+/u)[0];
    const tiene = composti.has(m[1].toLowerCase()) && !vocabolario.has((m[1] + dopo).toLowerCase());
    return (tiene ? testo : testo.slice(0, -1)) + seguito;                       // es. tecnico-scientifico
  }
  return `${testo} ${seguito}`;
}

function componi(pagine, corpo) {
  const righe = pagine.flat();
  const vocabolario = new Set(), composti = new Set();
  for (const r of righe) {
    for (const p of r.testo.toLowerCase().match(/[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/gu) || []) {
      vocabolario.add(p);
      if (p.includes("-")) composti.add(p.split("-")[0]);
    }
  }
  const pezzi = [];
  let prec = null, capolettera = "";
  for (const r of righe) {
    if (/^[«“"]?\p{L}$/u.test(r.testo) && r.corpo > corpo * 1.5) { capolettera = r.testo; continue; }
    let titolo = false;
    if (capolettera) { r.testo = capolettera + r.testo; capolettera = ""; } else titolo = eTitolo(r, corpo);
    const ultimo = pezzi[pezzi.length - 1];
    if (titolo) {
      if (ultimo?.titolo && prec.pagina === r.pagina && r.y0 - prec.y1 < 4 * (r.y1 - r.y0) && ultimo.testo.length < 150) {
        const stesso = Math.abs(prec.corpo - r.corpo) < 0.6 && !soloNumero(prec.testo);
        ultimo.testo += (stesso || /[^\p{L}\p{N}]$/u.test(ultimo.testo) ? " " : ". ") + r.testo;
        ultimo.corpo = Math.max(ultimo.corpo, r.corpo);
      } else {
        pezzi.push({ testo: r.testo, pagina: r.pagina, titolo: true, corpo: r.corpo });
      }
    } else if (!ultimo || ultimo.titolo || nuovoParagrafo(prec, r) ||
               (ultimo.testo.length > PARAGRAFO_MASSIMO && FINE_FRASE.test(prec.testo))) {
      pezzi.push({ testo: r.testo, pagina: r.pagina, titolo: false, corpo: r.corpo });
    } else {
      ultimo.testo = unisci(ultimo.testo, r.testo, vocabolario, composti);
    }
    prec = r;
  }
  for (const p of pezzi) p.testo = p.testo.replaceAll("\u00ad", "").trim();
  return pezzi.filter((p) => haParole(p.testo));
}

// --------------------------------------------------------------------- capitoli

const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, "");

// I segnalibri del PDF sono la divisione voluta dall'editore.
function iniziDaSegnalibri(sommario, pezzi) {
  let voci = [];
  for (const livello of [1, 2]) {
    voci = sommario.filter((s) => s.livello <= livello && s.titolo.trim() && s.pagina >= 0);
    if (voci.length >= 2) break;
  }
  if (voci.length < 2) return [];
  const inizi = [];
  let da = 0;
  for (const { titolo, pagina } of voci) {
    const cercato = norm(titolo);
    let scelto = -1, primo = -1;
    for (let i = da; i < pezzi.length; i++) {
      const p = pezzi[i];
      if (p.pagina < pagina) continue;
      if (p.pagina > pagina + 1) break;
      if (primo < 0) primo = i;
      const trovato = norm(p.testo);
      if (cercato && p.testo.length < 200 && (trovato.startsWith(cercato) ||
          (p.titolo && (trovato.includes(cercato) || cercato.includes(trovato))))) { scelto = i; break; }
    }
    let i = scelto >= 0 ? scelto : primo;
    if (i < 0) i = pezzi.findIndex((p, j) => j >= da && p.pagina >= pagina);
    if (i < 0 || (inizi.length && inizi[inizi.length - 1][0] === i)) continue;
    inizi.push([i, titolo.trim()]);
    da = i;
  }
  return inizi.length >= 2 ? inizi : [];
}

function iniziDaTitoli(pezzi) {
  const titoli = pezzi.map((p, i) => [i, p]).filter(([, p]) => p.titolo);
  const espliciti = titoli.filter(([, p]) => CAPITOLO.test(p.testo));
  if (espliciti.length >= 2) return espliciti.map(([i, p]) => [i, p.testo]);
  const gruppi = new Map();
  for (const [i, p] of titoli) {
    const k = Math.round(p.corpo);
    gruppi.set(k, [...(gruppi.get(k) || []), [i, p.testo]]);
  }
  const scelto = [...gruppi].sort((x, y) => y[0] - x[0]).find(([, g]) => g.length >= 2);
  return scelto ? scelto[1] : [];
}

function iniziAMisura(pezzi) {
  const inizi = [0];
  let lunghezza = 0, resto = pezzi.reduce((s, p) => s + p.testo.length, 0);
  pezzi.forEach((p, i) => {
    if (lunghezza >= LUNGHEZZA_PARTE && resto > LUNGHEZZA_PARTE * 0.3) { inizi.push(i); lunghezza = 0; }
    lunghezza += p.testo.length;
    resto -= p.testo.length;
  });
  if (inizi.length === 1) return [[0, "Testo completo"]];
  return inizi.map((i, n) => [i, `Parte ${n + 1}, da pagina ${pezzi[i].pagina + 1}`]);
}

function dividi(sommario, pezzi) {
  let inizi = iniziDaSegnalibri(sommario, pezzi);
  if (!inizi.length) inizi = iniziDaTitoli(pezzi);
  if (!inizi.length) inizi = iniziAMisura(pezzi);
  if (inizi[0][0] > 0) inizi.unshift([0, "Pagine iniziali"]);
  return inizi.map(([i, titolo], n) =>
    [titolo.replace(/\s+/g, " ").slice(0, 140), pezzi.slice(i, inizi[n + 1]?.[0] ?? pezzi.length)]);
}

// ---------------------------------------------------------------- frasi e brani

const ABBREVIAZIONI = new RegExp(
  "(?:^|[^\\p{L}\\p{N}_])(?:(?:sig|sigg|sig\\.ra|dott|dr|prof|ing|avv|arch|on|rev|san|ecc|es|pag|pagg|cap|art|fig|" +
  "vol|ed|cfr|vs|mr|mrs|ms|st|no|etc|e\\.g|i\\.e|m|mme|hr|bzw|sra?|p|n)|\\p{L})\\.$", "iu");

export function frasi(testo) {
  const trovate = [];
  let inizio = 0;
  for (const m of testo.matchAll(/[.!?…]+["'»”’)\]]*\s+(?=["'«“‘([—–¿¡]*[\p{Lu}\p{N}])/gu)) {
    const fine = m.index + m[0].length;
    if (ABBREVIAZIONI.test(testo.slice(inizio, fine).trimEnd())) continue;
    trovate.push(testo.slice(inizio, fine).trim());
    inizio = fine;
  }
  trovate.push(testo.slice(inizio).trim());
  return trovate.filter(Boolean);
}

function brani(testo) {
  const pronti = [];
  let attuale = "";
  for (let frase of frasi(testo)) {
    while (frase.length > LUNGHEZZA_BRANO * 2) {
      const pezzo = frase.slice(0, LUNGHEZZA_BRANO);
      let taglio = Math.max(...["; ", ": ", ", "].map((s) => pezzo.lastIndexOf(s)));
      if (taglio < 100) taglio = pezzo.lastIndexOf(" ");
      taglio = taglio >= 100 ? taglio + 1 : LUNGHEZZA_BRANO;
      if (attuale) pronti.push(attuale);
      attuale = "";
      pronti.push(frase.slice(0, taglio).trim());
      frase = frase.slice(taglio).trim();
    }
    if (attuale && attuale.length + frase.length > LUNGHEZZA_BRANO) {
      pronti.push(attuale);
      attuale = frase;
    } else {
      attuale = `${attuale} ${frase}`.trim();
    }
  }
  if (attuale) pronti.push(attuale);
  return pronti;
}

// ---------------------------------------------------------------- lingua e voce

const PAROLE = Object.entries({
  it: "il di che è la per un non sono con della una si nel gli più anche dei le ma come alla",
  en: "the of and to in is that it was for with as his he on be at by this had not are",
  fr: "le de et les des est un une que dans pour qui sur pas au il ne ce du avec était",
  es: "el de que y los en un del se las por con una su para es no al lo como más",
  de: "der die und das ist nicht zu den mit sich von dem ein eine auf für er sie es im",
}).map(([lingua, parole]) => [lingua, new Set(parole.split(" "))]);

function lingua(testo) {
  const parole = testo.slice(0, 200000).toLowerCase().match(/\p{L}+/gu) || [];
  const punti = PAROLE.map(([l, note]) => [l, parole.filter((p) => note.has(p)).length]);
  const [migliore, quante] = punti.sort((x, y) => y[1] - x[1])[0];
  return quante ? migliore : "it";
}

function daRomano(s) {
  const numeri = [...s.toUpperCase()].map((c) => ({ I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 })[c]);
  return numeri.reduce((tot, n, i) => tot + (n < Math.max(...numeri.slice(i)) ? -n : n), 0);
}

const SCIOGLI = {
  it: [["pagg\\.\\s*", "pagine "], ["pag\\.\\s*", "pagina "], ["cap\\.\\s*", "capitolo "], ["fig\\.\\s*", "figura "],
    ["p\\.\\s?es\\.", "per esempio"], ["ad es\\.", "ad esempio"], ["cfr\\.", "confronta"], ["ecc\\.", "eccetera"],
    ["sig\\.ra(?!\\p{L})", "Signora"], ["sig\\.", "Signor"], ["dott\\.ssa(?!\\p{L})", "Dottoressa"], ["dott\\.", "Dottor"],
    ["prof\\.ssa(?!\\p{L})", "Professoressa"], ["prof\\.", "Professor"]]
    .map(([schema, parola]) => [new RegExp(`(^|[^\\p{L}\\p{N}_])${schema}`, "giu"), `$1${parola}`]),
};

// Versione del brano per la voce: quella mostrata a schermo resta intatta.
export function testoDaLeggere(testo, l) {
  let t = testo.replace(/(?:https?:\/\/|www\.)\S+/g, "link").replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, "");
  t = t.replace(/^((?:capitolo|parte|libro|chapter|part|book|chapitre|cap[ií]tulo|kapitel)\s+)([IVXLCDM]+)(?![\p{L}\p{N}_])/iu,
    (_, nome, numero) => nome + daRomano(numero));
  for (const [schema, parola] of SCIOGLI[l] || []) t = t.replace(schema, parola);
  return t.replace(/[•▪■●*_#|<>[\]{}]+/g, " ").replace(/\s+/g, " ").trim();
}

// ------------------------------------------------------------------ tutto insieme

function titoloLibro(info, nomeFile) {
  const titolo = String(info?.Title || "").trim();
  if (titolo.length > 2 && !/microsoft word|untitled|senza titolo|\.\w{3,5}$/i.test(titolo)) return titolo.slice(0, 200);
  return nomeFile.replace(/\.[^.]+$/, "").replace(/[_\s]+/g, " ").trim().slice(0, 200) || "Libro senza titolo";
}

async function leggiSommario(doc) {
  const voci = [];
  const scendi = async (nodi, livello) => {
    for (const n of nodi || []) {
      let pagina = -1;
      try {
        const dest = typeof n.dest === "string" ? await doc.getDestination(n.dest) : n.dest;
        if (dest) pagina = typeof dest[0] === "number" ? dest[0] : await doc.getPageIndex(dest[0]);
      } catch { /* segnalibro rotto: si ignora */ }
      voci.push({ livello, titolo: n.title || "", pagina });
      if (livello < 2) await scendi(n.items, livello + 1);
    }
  };
  await scendi(await doc.getOutline().catch(() => null), 1);
  return voci;
}

export async function estraiLibro(pdfjs, dati, nomeFile, avanza = () => {}) {
  const lavoro = pdfjs.getDocument({ data: dati, isEvalSupported: false, useWasm: false, verbosity: 0 });
  let doc;
  try {
    doc = await lavoro.promise;
  } catch (e) {
    await lavoro.destroy();
    if (e?.name === "PasswordException") {
      throw new PdfNonLeggibile("Questo PDF è protetto da password. Togli la password e ricaricalo.");
    }
    if (["InvalidPDFException", "FormatError", "UnknownErrorException"].includes(e?.name)) {
      throw new PdfNonLeggibile("Questo file non si apre: forse non è un PDF, o è danneggiato.");
    }
    throw e;
  }
  try {
    const pagine = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n);
      pagine.push(righePagina(await p.getTextContent(), p.getViewport({ scale: 1 }), n - 1));
      p.cleanup();
      avanza(n / doc.numPages);
    }
    const tutte = pagine.flat();
    if (tutte.reduce((s, r) => s + r.testo.length, 0) < Math.max(40, 8 * pagine.length)) {
      throw new PdfNonLeggibile("In questo PDF ci sono solo immagini, come nelle scansioni, e non trovo testo da leggere. " +
        "Serve una versione con il testo selezionabile.");
    }
    const { info } = await doc.getMetadata().catch(() => ({ info: null }));
    const sommario = await leggiSommario(doc);
    const corpo = corpoPrincipale(tutte);
    const pezzi = componi(senzaContorno(pagine, corpo), corpo);
    if (!pezzi.length) throw new PdfNonLeggibile("Non ho trovato testo da leggere in questo PDF.");

    const elenco = [], capitoli = [];
    let par = 0;
    for (const [titolo, contenuto] of dividi(sommario, pezzi)) {
      const da = elenco.length;
      for (const p of contenuto) {
        for (const testo of brani(p.testo)) {
          if (haParole(testoDaLeggere(testo, ""))) elenco.push({ testo, par, titolo: p.titolo, pagina: p.pagina + 1 });
        }
        par++;
      }
      if (elenco.length > da) capitoli.push({ titolo, da, a: elenco.length });
    }
    return {
      titolo: titoloLibro(info, nomeFile), autore: String(info?.Author || "").trim().slice(0, 120),
      lingua: lingua(pezzi.map((p) => p.testo).join(" ")), pagine: pagine.length, capitoli, brani: elenco,
    };
  } finally {
    await lavoro.destroy();
  }
}

import { estraiLibro, PdfNonLeggibile, testoDaLeggere } from "./estrai.js";
import { disponibile, elencoVoci, parla, quandoCambianoLeVoci, sembraFerma, zitta } from "./voce.js";
import * as neurale from "./neurale.js";
import { cancella, duraturo, metti, prendi, ricorda, tuttiILibri } from "./archivio.js";

const $ = (id) => document.getElementById(id);
const CARATTERI_AL_SECONDO = 15;
const PESO_MASSIMO = 150 * 1024 * 1024;
const LINGUE = { it: "Italiano", en: "Inglese", fr: "Francese", es: "Spagnolo", de: "Tedesco" };
const DORSI = [
  ["#d4246b", "#fff"], ["#f9a8c4", "#5b1236"], ["#8f1d56", "#fff"], ["#fff5f8", "#b01c58"],
  ["#d3b2ea", "#5b1236"], ["#ffb8a3", "#5b1236"], ["#8b4aa0", "#fff"], ["#f27fa6", "#4a0d2b"],
];

let voci = [];
let libro = null;
let brano = 0;
let lettera = 0;                 // a che punto del brano è arrivata la voce
let capitolo = -1;
let suona = false;
let timer = null;
let ultimoScorrimento = 0;
let schermoAcceso = null;

// ------------------------------------------------------------ utilità

function durata(secondi) {
  const minuti = Math.max(1, Math.round(secondi / 60));
  if (minuti < 60) return `${minuti} min`;
  const resto = minuti % 60;
  return `${Math.floor(minuti / 60)} h${resto ? ` ${resto} min` : ""}`;
}

function crea(tag, testo, classe) {
  const e = document.createElement(tag);
  if (testo) e.textContent = testo;
  if (classe) e.className = classe;
  return e;
}

function avvisa(testo) {
  $("avviso").querySelector("p").textContent = testo;
  $("avviso").hidden = false;
}
const chiudiAvviso = () => { $("avviso").hidden = true; };
$("chiudi-avviso").onclick = chiudiAvviso;

const lunghezza = (l, da, a) => l.brani.slice(da, a).reduce((s, b) => s + b.testo.length, 0);
const segnalibro = (l) => Math.min(Number(ricorda.leggi(`segno-${l.id}`)) || 0, l.brani.length - 1);

function impronta(dati) {        // stesso PDF, stesso libro
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const x of dati) {
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ x, 0x5bd1e995) ^ (b >>> 15);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

// ----------------------------------------------------------- scaffale

function accorcia(testo, massimo) {
  if (testo.length <= massimo) return testo;
  return `${testo.slice(0, massimo).replace(/\s+\S*$/, "")}…`;
}

function dorso(l) {
  const n = parseInt(l.id.slice(0, 6), 16);
  const [colore, scritta] = DORSI[n % DORSI.length];
  const totale = lunghezza(l) || 1, secondi = totale / CARATTERI_AL_SECONDO;
  const letto = lunghezza(l, 0, segnalibro(l)) / totale;
  const spessore = Math.min(104, 50 + (secondi / 3600) * 7);
  const b = crea("button", "", "libro");
  b.style.cssText = `--dorso:${colore};--scritta:${scritta};--spessore:${spessore}px;` +
    `--altezza:${212 + (n >> 4) % 52}px;--righe:${spessore > 74 ? 3 : 2};--letto:${letto}`;
  b.append(crea("span", accorcia(l.titolo, spessore > 74 ? 54 : 34)));
  if (letto > 0) b.append(crea("i"));
  const resta = letto > 0 ? `mancano circa ${durata(secondi * (1 - letto))}` : `circa ${durata(secondi)} di ascolto`;
  const descrizione = [l.titolo, l.autore, resta].filter(Boolean).join(", ");
  b.setAttribute("aria-label", `Apri ${descrizione}`);
  b.onmouseenter = b.onfocus = () => { $("didascalia").textContent = descrizione; };
  b.onclick = () => { location.hash = `libro-${l.id}`; };
  const posto = crea("div", "", "posto-libro");
  posto.append(b);
  return posto;
}

async function mostraScaffale() {
  const libri = await tuttiILibri();
  document.querySelectorAll(".posto-libro:not(.in-arrivo)").forEach((e) => e.remove());
  const primoInArrivo = document.querySelector(".in-arrivo") || $("aggiungi");
  libri.forEach((l) => primoInArrivo.before(dorso(l)));
  $("didascalia").textContent = "";
  $("sottotitolo").textContent = libri.length
    ? "Scegli un libro e te lo leggo ad alta voce."
    : "Dammi un PDF e te lo leggo ad alta voce, saltando numeri di pagina, note e intestazioni.";
  const ultimo = libri.find((l) => l.id === ricorda.leggi("ultimoLibro") && segnalibro(l) > 0);
  $("riprendi").hidden = !ultimo;
  if (ultimo) {
    $("riprendi").textContent = `Riprendi ${ultimo.titolo}`;
    $("riprendi").onclick = () => { location.hash = `libro-${ultimo.id}`; };
  }
}

let pdfjs = null;
async function preparaPdfjs() {
  if (!pdfjs) {
    pdfjs = await import("./pdfjs/pdf.min.js");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("./pdfjs/pdf.worker.min.js", import.meta.url).href;
  }
  return pdfjs;
}

async function aggiungi(file, avanza) {
  if (file.size > PESO_MASSIMO) throw new PdfNonLeggibile("Questo PDF supera i 150 MB: è troppo pesante.");
  const dati = new Uint8Array(await file.arrayBuffer());
  const id = impronta(dati);
  if (!(await prendi(id))) {
    const nuovo = await estraiLibro(await preparaPdfjs(), dati, file.name, avanza);
    await metti({ ...nuovo, id, aggiunto: Date.now() });
  }
  return id;
}

async function carica(files) {
  const pdf = [...files].filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  if (!files.length) return;
  if (!pdf.length) return avvisa("Posso leggere solo file PDF.");
  chiudiAvviso();
  if (libro) location.hash = "scaffale-libri";
  const inArrivo = pdf.map((f) => {
    const posto = crea("div", "", "posto-libro in-arrivo");
    const b = crea("div", "", "libro arriva");
    b.style.cssText = "--dorso:var(--tenue);--scritta:var(--muro);--spessore:58px;--altezza:230px;--righe:2";
    b.append(crea("span", accorcia(`Sfoglio ${f.name}`, 34)));
    posto.append(b);
    $("aggiungi").before(posto);
    return posto;
  });
  let ultimo = null;
  const errori = [];
  for (const [i, f] of pdf.entries()) {
    try {
      ultimo = await aggiungi(f, (quanto) => { $("didascalia").textContent = `Sfoglio ${f.name}: ${Math.round(quanto * 100)}%`; });
    } catch (e) {
      if (!(e instanceof PdfNonLeggibile)) console.error(e);
      const testo = e instanceof PdfNonLeggibile ? e.message : "Non riesco a leggere questo PDF. Riprova.";
      errori.push(pdf.length > 1 ? `${f.name}: ${testo}` : testo);
    }
    inArrivo[i].remove();
  }
  $("didascalia").textContent = "";
  if (errori.length) avvisa(errori.join(" "));
  else if (!duraturo) avvisa("Questo browser non mi lascia conservare i libri: quando chiudi la pagina dovrai ricaricare il PDF.");
  if (ultimo && pdf.length === 1 && !libro) location.hash = `libro-${ultimo}`;
  else if (!libro) await mostraScaffale();
}
const provaCaricare = (files) => carica(files).catch((e) => {
  console.error(e);
  avvisa("Qualcosa non ha funzionato. Ricarica la pagina e riprova.");
});

$("aggiungi").onclick = () => $("file").click();
$("aggiungi").disabled = false;      // da qui in poi la pagina risponde ai tocchi
$("file").onchange = (e) => {
  const scelti = [...e.target.files];      // prima di svuotare il campo
  e.target.value = "";
  provaCaricare(scelti);
};

const portaFile = (e) => e.dataTransfer?.types.includes("Files");
addEventListener("dragover", (e) => { if (portaFile(e)) { e.preventDefault(); $("rilascia").hidden = false; } });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("rilascia").hidden = true; });
addEventListener("drop", (e) => {
  if (!portaFile(e)) return;
  e.preventDefault();
  $("rilascia").hidden = true;
  provaCaricare([...e.dataTransfer.files]);
});

// ------------------------------------------------------------ lettura

const secondiTra = (da, a) => lunghezza(libro, da, a) / CARATTERI_AL_SECONDO;

// Se la voce naturale ha fatto chiudere la pagina due volte, il dispositivo non la regge.
const troppoPesante = () => Number(ricorda.leggi("naturale-tentativi")) >= 2;

function riempiVoci() {
  voci = elencoVoci();
  if (!libro) return;
  const scelta = $("voce"), prima = scelta.value;
  scelta.replaceChildren();
  const naturali = neurale.possibile && neurale.sa(libro.lingua);
  if (naturali) {
    const gruppo = crea("optgroup");
    gruppo.label = "Voci naturali";
    for (const v of neurale.VOCI) {
      const o = crea("option", v.nome);
      o.value = v.id;
      gruppo.append(o);
    }
    scelta.append(gruppo);
  }
  const lingue = [libro.lingua, ...Object.keys(LINGUE).filter((l) => l !== libro.lingua)];
  for (const l of lingue) {
    const gruppo = crea("optgroup");
    gruppo.label = LINGUE[l];
    for (const v of voci.filter((x) => x.lingua === l)) {
      const o = crea("option", v.nome);
      o.value = v.id;
      gruppo.append(o);
    }
    if (gruppo.children.length) scelta.append(gruppo);
  }
  if (!voci.some((v) => v.lingua === libro.lingua)) {
    const o = crea("option", `${LINGUE[libro.lingua]}, automatica`);
    o.value = "";
    scelta.append(o);
  }
  const preferita = ricorda.leggi(`voce-${libro.lingua}`);
  const scelte = [preferita, suona ? prima : null];
  const valida = scelte.find((id) => id && [...scelta.options].some((o) => o.value === id));
  if (valida) scelta.value = valida;
  else if (naturali && !troppoPesante()) scelta.value = neurale.VOCI[0].id;
  else scelta.value = (voci.find((v) => v.lingua === libro.lingua) || { id: "" }).id;
}
quandoCambianoLeVoci(() => { if (elencoVoci().length !== voci.length) riempiVoci(); });

async function apriLibro(id) {
  const trovato = await prendi(id);
  if (location.hash !== `#libro-${id}`) return true;
  if (!trovato) return false;
  libro = trovato;
  ricorda.scrivi("ultimoLibro", id);
  document.title = libro.titolo;
  $("titolo-libro").textContent = libro.titolo;
  $("autore-libro").textContent = libro.autore;
  riempiVoci();
  $("lista-capitoli").replaceChildren(...libro.capitoli.map((c) => {
    const b = crea("button");
    b.append(crea("span", c.titolo), crea("small", durata(secondiTra(c.da, c.a))));
    b.onclick = () => { chiudiCapitoli(); scrollTo(0, 0); vaiA(c.da); };
    const li = crea("li");
    li.append(b);
    return li;
  }));
  $("casa").hidden = true;
  $("lettura").hidden = false;
  capitolo = -1;
  ultimoScorrimento = 0;
  mostraBrano(segnalibro(libro));
  return true;
}

function mostraCapitolo(n) {
  capitolo = n;
  const { da, a } = libro.capitoli[n];
  const foglio = document.createDocumentFragment();
  let blocco = null, par = null;
  for (let i = da; i < a; i++) {
    const b = libro.brani[i];
    if (b.par !== par) {
      blocco = crea(b.titolo ? "h3" : "p");
      foglio.append(blocco);
      par = b.par;
    } else {
      blocco.append(" ");
    }
    const s = crea("span", b.testo);
    s.dataset.brano = i;
    blocco.append(s);
  }
  $("pagina").replaceChildren(foglio);
  $("cursore").max = Math.max(1, a - da - 1);
  $("cursore").disabled = a - da < 2;
  [...$("lista-capitoli").children].forEach((li, i) => {
    if (i === n) li.firstChild.setAttribute("aria-current", "true");
    else li.firstChild.removeAttribute("aria-current");
  });
}

function mostraBrano(n) {
  brano = n;
  lettera = 0;
  const c = libro.capitoli.findIndex((x) => n >= x.da && n < x.a);
  const nuovoCapitolo = c !== capitolo;
  if (nuovoCapitolo) mostraCapitolo(c);
  document.querySelector("#pagina .ora")?.classList.remove("ora");
  const attuale = document.querySelector(`#pagina [data-brano="${n}"]`);
  attuale.classList.add("ora");
  // Se Giulia sta scorrendo il testo per conto suo, non glielo sposto sotto gli occhi.
  if (n === libro.capitoli[c].da && nuovoCapitolo) scrollTo(0, 0);
  else if (nuovoCapitolo || Date.now() - ultimoScorrimento > 5000) {
    const calmo = nuovoCapitolo || matchMedia("(prefers-reduced-motion: reduce)").matches;
    attuale.scrollIntoView({ block: "center", behavior: calmo ? "auto" : "smooth" });
  }
  $("cursore").value = n - libro.capitoli[c].da;
  aggiornaStato();
}

function aggiornaStato() {
  if (!libro) return;
  $("cursore").style.setProperty("--fatto", `${(100 * $("cursore").value) / $("cursore").max}%`);
  const c = libro.capitoli[capitolo];
  const testo = `Pagina ${libro.brani[brano].pagina}, restano ${durata(secondiTra(brano, c.a) / $("velocita").value)}`;
  $("cursore").setAttribute("aria-valuetext", testo);
  $("stato").textContent = document.body.classList.contains("attesa") ? "Preparo la voce…" : testo;
}

const chiudiCapitoli = () => {
  $("capitoli").classList.remove("aperto");
  $("apri-capitoli").setAttribute("aria-expanded", "false");
};
$("apri-capitoli").onclick = () => {
  $("apri-capitoli").setAttribute("aria-expanded", $("capitoli").classList.toggle("aperto"));
  scrollTo(0, 0);
};
for (const gesto of ["wheel", "touchmove"]) {
  addEventListener(gesto, () => { ultimoScorrimento = Date.now(); }, { passive: true });
}

// ------------------------------------------------------------- ascolto

function attesa(si) {
  document.body.classList.toggle("attesa", si);
  aggiornaStato();
}

async function tieniAcceso(si) {
  try {
    if (si && !schermoAcceso) {
      schermoAcceso = await navigator.wakeLock.request("screen");
      schermoAcceso.addEventListener("release", () => { schermoAcceso = null; });
      if (!suona) schermoAcceso.release();
    } else if (!si) await schermoAcceso?.release();
  } catch { /* non permesso qui: lo schermo segue le impostazioni del dispositivo */ }
}

// Riparte dall'inizio della frase in cui la voce si era fermata.
function inizioFrase(testo, fino) {
  let inizio = 0;
  for (const m of testo.slice(0, fino).matchAll(/[.!?…;:]["'»”’)]*\s+/g)) inizio = m.index + m[0].length;
  return inizio;
}

const naturale = () => neurale.eNaturale($("voce").value);
const daDire = (n) => testoDaLeggere(libro.brani[n].testo, libro.lingua);

function leggiNaturale() {
  const mio = libro, n = brano;
  suona = true;
  document.body.classList.add("suona");
  $("play").setAttribute("aria-label", "Pausa");
  attesa(true);
  ricorda.scrivi("naturale-tentativi", (Number(ricorda.leggi("naturale-tentativi")) || 0) + 1);
  neurale.parla(daDire(n), {
    punto: lettera, voce: $("voce").value, lingua: libro.lingua, velocita: Number($("velocita").value),
    parte: () => {
      ricorda.scrivi("naturale-tentativi", 0);
      attesa(false);
      const prossimi = [];
      for (let i = n + 1; i <= n + 4 && i < mio.brani.length; i++) prossimi.push(daDire(i));
      neurale.anticipa(prossimi, $("voce").value, mio.lingua);
      raccontaAlSistema();
    },
    avanza: (dove) => { lettera = dove; },
    fine: branoFinito,
    errore: (tipo) => {
      pausa();
      if (tipo === "not-allowed") avvisa("Il browser aspetta un tuo tocco: premi di nuovo il cuore.");
      else avvisa("La voce naturale si è inceppata. Premi di nuovo il cuore, oppure scegli una voce del dispositivo.");
    },
  });
}

// Titolo e tasti sulla schermata di blocco.
function raccontaAlSistema() {
  if (!("mediaSession" in navigator) || !libro) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: libro.capitoli[capitolo].titolo, artist: libro.autore, album: libro.titolo,
    artwork: [{ src: "icona-512.png", sizes: "512x512", type: "image/png" }],
  });
}
if ("mediaSession" in navigator) {
  const tasti = { play: "play", pause: "play", previoustrack: "prima", nexttrack: "dopo" };
  for (const [azione, tasto] of Object.entries(tasti)) {
    navigator.mediaSession.setActionHandler(azione, () => {
      if (libro && (tasto !== "play" || suona === (azione === "pause"))) $(tasto).click();
    });
  }
}

// La prima volta la voce naturale va scaricata.
const VOCI_PRONTE = "Le voci naturali sono pronte. Tocca il cuore per ascoltare.";
let voceScaricata = false;
neurale.scaricata().then((si) => { voceScaricata = si; });

function proponiVoce() {
  $("proposta-peso").textContent = `Le voci naturali pesano ${neurale.MEGA} MB: si scaricano una volta sola, meglio con il Wi-Fi. ` +
    "Poi funzionano anche senza internet, e il testo dei tuoi libri resta qui.";
  const riserva = voci.find((v) => v.lingua === libro.lingua);
  $("usa-dispositivo").hidden = !riserva;
  if (riserva) $("usa-dispositivo").textContent = `Per ora usa ${riserva.nome}`;
  $("proposta").showModal();
}
$("usa-dispositivo").onclick = () => {
  $("proposta").close();
  $("voce").value = voci.find((v) => v.lingua === libro.lingua).id;
  leggi();
};
$("scarica-voce").onclick = async () => {
  $("scarica-voce").disabled = true;
  $("barra").hidden = false;
  try {
    await neurale.scarica((quanto) => {
      $("barra").value = quanto;
      $("scarica-voce").textContent = `Scarico: ${Math.floor(quanto * 100)}%`;
    });
    voceScaricata = true;
    if ($("proposta").open) $("proposta").close();
    if (libro && !suona) {
      $("voce").value = neurale.eNaturale(ricorda.leggi(`voce-${libro.lingua}`)) ? ricorda.leggi(`voce-${libro.lingua}`) : neurale.VOCI[0].id;
    }
    // Con la ricarica la voce può usare più processori: è il momento giusto, il segnalibro è salvo.
    if (navigator.serviceWorker?.controller && !window.crossOriginIsolated && !suona) {
      sessionStorage.setItem("voci-pronte", "1");
      location.reload();
      return;
    }
    avvisa(VOCI_PRONTE);
  } catch (e) {
    console.error(e);
    if ($("proposta").open) $("proposta").close();
    avvisa("Lo scaricamento si è interrotto. Controlla la connessione e lo spazio libero, poi riprova: riparte da dov'era.");
  }
  $("barra").hidden = true;
  $("scarica-voce").disabled = false;
  $("scarica-voce").textContent = "Scarica le voci";
};

function leggi() {
  zitta();
  if (naturale()) {
    if (voceScaricata) { tieniAcceso(false); return leggiNaturale(); }
    if (suona) pausa();
    return proponiVoce();
  }
  neurale.zitta();
  if (!disponibile) return avvisa("Questo browser non sa leggere ad alta voce. Su iPad apri la pagina con Safari.");
  suona = true;
  document.body.classList.add("suona");
  $("play").setAttribute("aria-label", "Pausa");
  const testo = testoDaLeggere(libro.brani[brano].testo, libro.lingua);
  const scelta = voci.find((v) => v.id === $("voce").value);
  attesa(true);
  parla(testo, {
    da: inizioFrase(testo, lettera),
    voce: scelta?.voce, lingua: libro.lingua, velocita: Number($("velocita").value),
    parte: () => attesa(false),
    avanza: (n) => { lettera = n; },
    fine: branoFinito,
    errore: (tipo) => {
      pausa();
      if (tipo === "not-allowed") avvisa("Il browser aspetta un tuo tocco: premi di nuovo il cuore.");
      else avvisa("La voce non è partita. Controlla volume e modalità silenziosa, poi premi di nuovo il cuore. Se non basta, prova un'altra voce.");
    },
  });
  tieniAcceso(true);
}

function pausa() {
  suona = false;
  zitta();
  neurale.zitta();
  tieniAcceso(false);
  document.body.classList.remove("suona");
  $("play").setAttribute("aria-label", "Ascolta");
  attesa(false);
}

function vaiA(n) {
  if (n < 0 || n >= libro.brani.length) return;
  mostraBrano(n);
  ricorda.scrivi(`segno-${libro.id}`, n);
  if (suona) leggi();
}

function branoFinito() {
  if (brano + 1 >= libro.brani.length) {
    pausa();
    lettera = 0;
    $("stato").textContent = "Fine del libro.";
    return;
  }
  if (brano + 1 >= libro.capitoli[capitolo].a && $("timer").value === "capitolo") {
    $("timer").value = "";
    pausa();
  }
  vaiA(brano + 1);
}

$("play").onclick = () => (suona ? pausa() : leggi());
$("prima").onclick = () => vaiA(lettera > 60 || brano === 0 ? brano : brano - 1);   // prima ricomincia il brano
$("dopo").onclick = () => vaiA(brano + 1);
$("cursore").oninput = (e) => {
  ultimoScorrimento = 0;
  mostraBrano(libro.capitoli[capitolo].da + Number(e.target.value));
};
$("cursore").onchange = () => vaiA(brano);
$("pagina").onclick = (e) => {
  const s = e.target.closest("[data-brano]");
  if (!s || String(getSelection())) return;
  suona = true;
  vaiA(Number(s.dataset.brano));
};

$("voce").onchange = () => {
  ricorda.scrivi(`voce-${libro.lingua}`, $("voce").value);
  if (suona) leggi();
};
$("velocita").value = ricorda.leggi("velocita") || "1";
if (!$("velocita").value) $("velocita").value = "1";
$("velocita").onchange = (e) => {
  ricorda.scrivi("velocita", e.target.value);
  if (suona && naturale()) { neurale.cambiaVelocita(Number(e.target.value)); aggiornaStato(); }
  else if (suona) leggi();
  else aggiornaStato();
};
$("timer").onchange = (e) => {
  clearTimeout(timer);
  const minuti = Number(e.target.value);
  if (minuti) timer = setTimeout(() => { if (libro) pausa(); $("timer").value = ""; }, minuti * 60000);
};

// Con lo schermo bloccato l'iPad può zittire la voce: al ritorno si riprende.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !suona) return;
  if (naturale()) {
    if (neurale.ferma()) leggi();
    return;
  }
  tieniAcceso(true);
  setTimeout(() => { if (suona && !document.hidden && sembraFerma()) leggi(); }, 600);
});
addEventListener("pagehide", () => { zitta(); neurale.zitta(); });
addEventListener("pageshow", (e) => { if (e.persisted && libro) pausa(); });

$("togli").onclick = () => {
  pausa();
  $("domanda-titolo").textContent = `Tolgo “${libro.titolo}” dallo scaffale?`;
  $("domanda").showModal();
};
$("annulla").onclick = () => $("domanda").close();
$("conferma-togli").onclick = async () => {
  $("domanda").close();
  const { id } = libro;
  try {
    await cancella(id);
    ricorda.togli(`segno-${id}`);
    location.hash = "scaffale-libri";
  } catch {
    avvisa("Non riesco a togliere il libro. Riprova.");
  }
};

addEventListener("keydown", (e) => {
  if (!libro || $("domanda").open || $("proposta").open || e.metaKey || e.ctrlKey || e.altKey || e.target.closest("select, input")) return;
  if (e.key === " " && !e.target.closest("button, a")) { e.preventDefault(); $("play").click(); }
  if (e.key === "ArrowLeft") $("prima").click();
  if (e.key === "ArrowRight") $("dopo").click();
});

// ------------------------------------------------------------ percorso

async function vai() {
  const id = location.hash.match(/^#libro-([0-9a-f]{16})$/)?.[1];
  if (libro) pausa();
  libro = null;
  chiudiCapitoli();
  try {
    if (id) {
      if (await apriLibro(id)) return;
      history.replaceState(null, "", "#scaffale-libri");
    }
    $("lettura").hidden = true;
    $("casa").hidden = false;
    document.title = "Ciao Giulia";
    await mostraScaffale();
  } catch (e) {
    console.error(e);
    avvisa("Non riesco ad aprire lo scaffale. Ricarica la pagina.");
  }
}
addEventListener("hashchange", vai);
vai();

// Funziona anche senza internet, quando la pagina è aperta dal suo sito.
let toccata = false;
for (const gesto of ["pointerdown", "keydown", "dragover"]) addEventListener(gesto, () => { toccata = true; }, { once: true });
try {
  if (sessionStorage.getItem("voci-pronte")) { sessionStorage.removeItem("voci-pronte"); avvisa(VOCI_PRONTE); }
} catch { /* niente memoria di sessione: pazienza */ }
if (window.top === window && navigator.serviceWorker) {
  navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then(() => {
    // Alla prima visita serve una ricarica perché la voce naturale possa usare più processori,
    // ma solo se nessuno ha ancora toccato la pagina.
    if (window.crossOriginIsolated || toccata || libro || document.querySelector(".in-arrivo") || sessionStorage.getItem("ricaricata")) return;
    sessionStorage.setItem("ricaricata", "1");
    location.reload();
  }).catch(() => {});
}

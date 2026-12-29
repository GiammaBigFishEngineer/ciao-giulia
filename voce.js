// La voce del dispositivo (Web Speech). Su iPad pausa e ripresa native sono
// inaffidabili: qui la pausa ferma la voce e la ripresa riparte dalla frase.

const sintesi = window.speechSynthesis;
const SCHERZOSE = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|good news|jester|organ|superstar|trinoids|whisper|zarvox|fred|junior|kathy|ralph|deranged|hysterical|princess|pipe organ)\b/i;
const ROBOTICHE = /^(eddy|flo|grandma|grandpa|nonna|nonno|reed|rocko|sandy|shelley)\b/i;

export const disponibile = Boolean(sintesi && window.SpeechSynthesisUtterance);

function pregio(v) {
  if (/premium/i.test(v.voiceURI + v.name)) return 3;
  if (/enhanced|ottimizzata|migliorata|siri|natural/i.test(v.voiceURI + v.name)) return 2;
  if (ROBOTICHE.test(v.name)) return 0;
  return /super-compact/.test(v.voiceURI) ? 0.5 : 1;
}

export function elencoVoci() {
  if (!disponibile) return [];
  const viste = new Set();
  return sintesi.getVoices()
    .filter((v) => !SCHERZOSE.test(v.name))
    .map((v) => ({
      id: v.voiceURI, lingua: v.lang.slice(0, 2).toLowerCase(), pregio: pregio(v), voce: v,
      nome: v.name.replace(/ \([^()]*\([^()]*\)\)$/, "").replace(/^(Microsoft|Google) /, ""),
    }))
    .sort((x, y) => y.pregio - x.pregio || y.voce.localService - x.voce.localService)
    // La stessa voce può comparire in più qualità: resta la migliore.
    .filter((v) => !viste.has(v.voce.lang + v.nome) && viste.add(v.voce.lang + v.nome));
}

export function quandoCambianoLeVoci(fai) {
  if (!disponibile) return;
  sintesi.addEventListener?.("voiceschanged", fai);
  for (const ms of [250, 1000, 3000]) setTimeout(fai, ms);   // Safari a volte non avvisa
}

const REGIONI = { it: "it-IT", en: "en-US", fr: "fr-FR", es: "es-ES", de: "de-DE" };
let turno = 0;
let attuale = null;      // tenuto vivo: altrimenti Safari può perderne gli eventi
let ultimoSegno = 0;

export function parla(testo, { da = 0, voce, lingua, velocita, parte, avanza, fine, errore }) {
  const mio = ++turno;
  let partita = false;
  const inizia = (tentativo) => {
    if (mio !== turno) return;
    const u = new SpeechSynthesisUtterance(testo.slice(da));
    attuale = u;
    if (voce) u.voice = voce;
    u.lang = voce?.lang || REGIONI[lingua];
    u.rate = velocita;
    u.onstart = () => {
      if (mio !== turno || u !== attuale) return;
      partita = true;
      ultimoSegno = Date.now();
      parte();
    };
    u.onboundary = (e) => {
      if (mio !== turno || u !== attuale) return;
      ultimoSegno = Date.now();
      avanza(da + e.charIndex);
    };
    u.onend = () => { if (mio === turno && u === attuale) fine(); };
    u.onerror = (e) => {
      if (mio !== turno || u !== attuale) return;
      turno++;
      errore(e.error);
    };
    sintesi.resume();
    sintesi.speak(u);
    setTimeout(() => {
      if (mio !== turno || partita || document.hidden) return;
      attuale = null;
      sintesi.cancel();
      if (tentativo === 0) setTimeout(() => inizia(1), 150);
      else { turno++; errore("muta"); }
    }, 4000);
  };
  if (sintesi.speaking || sintesi.pending) {
    sintesi.cancel();
    // Il primo tocco deve far partire la voce subito; dopo, serve un attimo per il cancel.
    setTimeout(() => inizia(0), 60);
  } else {
    inizia(0);
  }
}

export function zitta() {
  turno++;
  attuale = null;
  if (disponibile) sintesi.cancel();
}

export const sembraFerma = () => !sintesi.speaking || sintesi.paused || Date.now() - ultimoSegno > 4000;

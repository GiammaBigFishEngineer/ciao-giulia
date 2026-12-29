// La voce neurale inciampa sulle cifre: in italiano le scriviamo a parole.

const UNITA = ("zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici " +
  "quindici sedici diciassette diciotto diciannove").split(" ");
const DECINE = ",,venti,trenta,quaranta,cinquanta,sessanta,settanta,ottanta,novanta".split(",");
const ORDINALI = ",primo,secondo,terzo,quarto,quinto,sesto,settimo,ottavo,nono,decimo".split(",");

function sottoMille(n) {
  if (n < 20) return UNITA[n];
  if (n < 100) {
    const u = n % 10, d = DECINE[Math.floor(n / 10)];
    if (!u) return d;
    return (u === 1 || u === 8 ? d.slice(0, -1) : d) + (u === 3 ? "tré" : UNITA[u]);
  }
  const c = Math.floor(n / 100), resto = n % 100;
  const cento = c === 1 ? "cento" : UNITA[c] + "cento";
  if (!resto) return cento;
  return (resto >= 80 && resto < 90 ? cento.slice(0, -1) : cento) + sottoMille(resto);
}

export function inLettere(n) {
  if (n < 1000) return sottoMille(n);
  if (n < 1e6) {
    const m = Math.floor(n / 1000), resto = n % 1000;
    return (m === 1 ? "mille" : sottoMille(m).replace(/tré$/, "tre") + "mila") + (resto ? sottoMille(resto) : "");
  }
  const [base, uno, molti] = n < 1e9 ? [1e6, "un milione", "milioni"] : [1e9, "un miliardo", "miliardi"];
  const m = Math.floor(n / base), resto = n % base;
  return (m === 1 ? uno : `${sottoMille(m)} ${molti}`) + (resto ? ` ${inLettere(resto)}` : "");
}

const cifre = (s) => (s.length > 12 || /^0\d/.test(s) ? [...s].map((c) => UNITA[c]).join(" ") : inLettere(Number(s)));

export function numeriInLettere(testo) {
  return testo
    .replace(/(\d)\s*%/g, "$1 per cento")
    .replace(/€\s*(\d[\d.,]*\d|\d)/g, "$1 euro").replace(/(\d)\s*€/g, "$1 euro")
    .replace(/(^|[^\d.,])([1-9]|10)[°º](?!\s*C)/g, (_, a, n) => a + ORDINALI[n])
    .replace(/(^|[^\d])([1-9]|10)ª/g, (_, a, n) => a + ORDINALI[n].replace(/o$/, "a"))
    .replace(/(\d):(?=\d)/g, "$1 e ")
    .replace(/(\d)[-–](?=\d)/g, "$1, ")
    .replace(/(^|[^\d.,])(\d{1,3}(?:\.\d{3})+)(?![\d]|\.\d)/g, (_, a, n) => a + n.replaceAll(".", ""))
    .replace(/(\d+),(\d+)/g, (_, i, d) => `${cifre(i)} virgola ${cifre(d)}`)
    .replace(/(\p{L})(\d)/gu, "$1 $2").replace(/(\d)(\p{L})/gu, "$1 $2")
    .replace(/\d+/g, cifre);
}

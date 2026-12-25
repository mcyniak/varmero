/**
 * Narzędzia: porównywanie polskich adresów i nazwisk, daty, identyfikatory.
 * Wszystko tutaj to czyste funkcje (bez sieci i bazy) – testowane w test/narzedzia.test.js.
 */
import { KONFIG } from './konfig.js';

/** Błąd z komunikatem dla pracownika (bez żargonu). */
export class BladAplikacji extends Error {
  constructor(komunikat, kod, szczegoly) {
    super(komunikat);
    this.name = 'BladAplikacji';
    this.kod = kod || 'blad';
    this.szczegoly = szczegoly || null;
  }
}

export function bezPolskichZnakow(s) {
  return String(s == null ? '' : s)
    .replace(/ł/g, 'l').replace(/Ł/g, 'L')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Tekst do porównań: małe litery, bez ogonków, bez „ul.”/„gm.”, tylko litery/cyfry/spacje. */
export function normalizuj(s) {
  return bezPolskichZnakow(s).toLowerCase()
    .replace(/\b(ul|al|os|pl|gm|gmina)\b\.?/g, ' ')
    .replace(/(\d)\s+([a-z])\b/g, '$1$2')        // „16 A” -> „16a”
    .replace(/[^a-z0-9\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokeny(s) {
  const t = normalizuj(s);
  return t ? t.split(' ') : [];
}

/** Numer domu do porównań: „21 A” -> „21a”, „16/2” zostaje, „bn” -> „bn”. */
export function normalizujNumer(s) {
  return bezPolskichZnakow(s).toLowerCase().replace(/\s+/g, '').replace(/[^0-9a-z\/]/g, '');
}

export function czyNumerDomu(token) {
  return /^\d+[a-z]?(\/\d+[a-z]?)?$/.test(token) || token === 'bn';
}

/**
 * Rozbija adres na część nazwową i numer domu.
 * „Testowo, Polna 13” -> { slowa: ['testowo','polna'], numer: '13' }
 * „Dolna Wieś Kolonia, 16A” -> { slowa: ['dolna','wies','kolonia'], numer: '16a' }
 */
export function rozbijAdres(s) {
  let tekst = String(s == null ? '' : s).replace(/\b\d{2}-\d{3}\b/g, ' ');   // bez kodu pocztowego
  // dopiski biura w nawiasach („Łącko 362 (1062)”, „191A (prawidłowo 191H)”) = numery alternatywne
  const alternatywne = [];
  tekst = tekst.replace(/\(([^)]*)\)/g, (m, w) => {
    tokeny(w).forEach((t) => { if (czyNumerDomu(t) && t !== 'bn') alternatywne.push(t); });
    return ' ';
  });
  const t = tokeny(tekst);
  let numer = '';
  for (let i = t.length - 1; i >= 0; i--) {
    if (czyNumerDomu(t[i])) { numer = t[i]; t.splice(i, 1); break; }
  }
  return { slowa: t, numer, alternatywne };
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const v0 = new Array(b.length + 1), v1 = new Array(b.length + 1);
  for (let i = 0; i <= b.length; i++) v0[i] = i;
  for (let i = 0; i < a.length; i++) {
    v1[0] = i + 1;
    for (let j = 0; j < b.length; j++) {
      const koszt = a[i] === b[j] ? 0 : 1;
      v1[j + 1] = Math.min(v1[j] + 1, v0[j + 1] + 1, v0[j] + koszt);
    }
    for (let j = 0; j <= b.length; j++) v0[j] = v1[j];
  }
  return v1[b.length];
}

/** Czy dwa słowa są „tym samym” z tolerancją literówki (1 znak dla słów ≥ 5 liter). */
export function podobneSlowo(a, b) {
  if (a === b) return true;
  const dl = Math.min(a.length, b.length);
  if (dl >= 5 && levenshtein(a, b) <= 1) return true;
  if (dl >= 9 && levenshtein(a, b) <= 2) return true;
  return false;
}

/** Jaka część słów z `szukane` występuje w `w` (0..1). */
export function pokrycieSlow(szukane, w) {
  if (!szukane.length) return 0;
  let trafione = 0;
  szukane.forEach((s) => { if (w.some((x) => podobneSlowo(s, x))) trafione++; });
  return trafione / szukane.length;
}

/**
 * Ocena zgodności dwóch adresów (0..1). Numer domu musi się zgadzać – inaczej 0.
 * Słowa krótszego adresu muszą występować w dłuższym (np. Varmero „Polna 13”
 * w tabeli „Testowo, Polna 13”).
 */
export function zgodnoscAdresow(a, b) {
  const A = rozbijAdres(a), B = rozbijAdres(b);
  const numeryZgodne = A.numer && B.numer && (A.numer === B.numer || A.alternatywne.indexOf(B.numer) >= 0 || B.alternatywne.indexOf(A.numer) >= 0);
  if (!numeryZgodne) return 0;
  const krotszy = A.slowa.length <= B.slowa.length ? A : B;
  const dluzszy = krotszy === A ? B : A;
  if (!krotszy.slowa.length) return 0.5;
  return pokrycieSlow(krotszy.slowa, dluzszy.slowa);
}

/** Podobieństwo osób po nazwiskach/imionach (0..1): część słów krótszego zapisu w dłuższym. */
export function zgodnoscOsob(a, b) {
  const A = tokeny(a).filter((x) => x.length > 1 && x !== 'i');
  const B = tokeny(b).filter((x) => x.length > 1 && x !== 'i');
  if (!A.length || !B.length) return 0;
  const krotszy = A.length <= B.length ? A : B, dluzszy = krotszy === A ? B : A;
  return pokrycieSlow(krotszy, dluzszy);
}

/** Wspólne nazwisko (rdzeń bez końcówek -ski/-ska itp.) – do dopasowania podpisu instalatora. */
export function rdzenNazwiska(s) {
  return normalizuj(s).replace(/(owie|owa|ski|ska|cki|cka|dzki|dzka)$/, '');
}

function nazwaGminy(s) {
  return normalizuj(s).replace(/^gmina /, '');
}

/** Czy gmina z Varmero pasuje do listy gmin inwestycji (z tolerancją literówek). */
export function gminaPasuje(gminaVarmero, listaGmin) {
  const g = nazwaGminy(gminaVarmero);
  if (!g) return false;
  return listaGmin.some((x) => {
    const n = nazwaGminy(x);
    return n && (n === g || podobneSlowo(n, g));
  });
}

/**
 * Czy nazwa folderu i adres to ten sam adres: ten sam numer domu i te same słowa (z tolerancją literówki),
 * bez słów z `pomijane` (np. nazwa gminy inwestycji). „Polna, 5” = „Polna 5”,
 * „Testowo, Lipowa 5” = „Lipowa 5” (gdy pomijane = ['Testowo']), ale „Górna Wieś 17” ≠ „Górna Wieś Kolonia 17”.
 */
export function tenSamAdres(a, b, pomijane = []) {
  const A = rozbijAdres(a), B = rozbijAdres(b);
  if (!A.numer || A.numer !== B.numer) return false;
  const pom = pomijane.flatMap((x) => tokeny(x));
  const bez = (slowa) => slowa.filter((w) => !pom.some((p) => podobneSlowo(p, w)));
  const x = bez(A.slowa), y = bez(B.slowa);
  if (x.length !== y.length) return false;
  const uzyte = new Set();
  return x.every((w) => {
    const i = y.findIndex((v, j) => !uzyte.has(j) && podobneSlowo(w, v));
    if (i < 0) return false;
    uzyte.add(i);
    return true;
  });
}

export function listaZTekstu(s) {
  return String(s || '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
}

/* ---------- daty (strefa Europe/Warsaw) ---------- */

function czesciDaty(d) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: KONFIG.STREFA, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  const p = Object.fromEntries(f.formatToParts(d || new Date()).map((x) => [x.type, x.value]));
  if (p.hour === '24') p.hour = '00';
  return p;
}

export function dzisISO() {
  const p = czesciDaty();
  return `${p.year}-${p.month}-${p.day}`;
}

export function terazISO() {
  const p = czesciDaty();
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** „2026-12-22” -> „22.12.2026” */
export function dataPL(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? m[3] + '.' + m[2] + '.' + m[1] : String(iso || '');
}

/**
 * Data odczytana z pisma: „04.05.26”, „4.5.2026”, „04-05-2026”, „2026-05-04” -> „2026-05-04”.
 * Zwraca '' gdy nie da się jednoznacznie odczytać.
 */
export function dataZTekstu(s) {
  const t = String(s || '').trim();
  let m = /^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})$/.exec(t);
  if (m) return zlozDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-.\/ ](\d{1,2})[-.\/ ](\d{2}|\d{4})$/.exec(t);
  if (m) {
    let rok = +m[3];
    if (rok < 100) rok += 2000;
    return zlozDate(rok, +m[2], +m[1]);
  }
  return '';
}

function zlozDate(r, mies, d) {
  if (mies < 1 || mies > 12 || d < 1 || d > 31 || r < 2020 || r > 2100) return '';
  const dt = new Date(Date.UTC(r, mies - 1, d));
  if (dt.getUTCMonth() !== mies - 1) return '';
  return r + '-' + (mies < 10 ? '0' : '') + mies + '-' + (d < 10 ? '0' : '') + d;
}

export function nowyId(prefiks) {
  return (prefiks || '') + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
}

export function bezpiecznyJSON(s, domyslnie) {
  if (s == null || s === '') return domyslnie;
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s); } catch (e) { return domyslnie; }
}

/** SHA-256 bajtów jako tekst szesnastkowy. */
export async function sha256Hex(bajty) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bajty));
  let s = '';
  for (const b of d) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Numer kolumny (1..) -> litery („BZ”). */
export function literaKolumny(n) {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Litery („BZ”) -> numer kolumny (1..). Zwraca 0 dla niepoprawnych. */
export function numerKolumny(litery) {
  const s = String(litery || '').trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(s)) return 0;
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n;
}

/**
 * Nazwa pliku protokołu -> wskazówki adresowe.
 * „Dolna Wieś 21a  gm.Testowo.pdf” -> { gmina: 'Testowo', adres: 'Dolna Wieś 21a', numer: '21a', slowa: ['dolna','wies'] }
 */
export function analizujNazwePliku(nazwa) {
  let s = String(nazwa || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const wynik = { gmina: '', adres: '', numer: '', slowa: [], czytelna: false };
  const m = /(?:^|[\s,(])(?:gmina|gm\.?)\s*([^,()]+?)\s*\)?$/i.exec(s);
  if (m) {
    wynik.gmina = m[1].trim();
    s = s.slice(0, m.index).replace(/[,\s(]+$/, '').trim();
  }
  s = s.replace(/^(protok[oó]ł|protokol|pu|skan)(?=[\s\-_:]|$)[\s\-_:]*(uruchomienia)?[\s\-_:]*(varmero)?\s*/i, '').trim();
  const r = rozbijAdres(s);
  wynik.adres = s;
  wynik.numer = r.numer;
  wynik.slowa = r.slowa;
  wynik.czytelna = !!(r.numer && r.slowa.some((w) => /[a-z]/.test(w)));
  return wynik;
}

/** Identyfikator pliku/folderu Google z linku albo samego identyfikatora. */
export function idZLinkuGoogle(s) {
  const t = String(s || '').trim();
  const m = /\/(?:folders|d)\/([\w-]{10,})/.exec(t) || /[?&]id=([\w-]{10,})/.exec(t);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(t) ? t : '';
}

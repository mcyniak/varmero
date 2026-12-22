/**
 * Baza danych = Cloudflare D1 (SQLite).
 *  - rekordy:   wpisy tabel aplikacji (uruchomienia, inwestycje, instalatorzy, użytkownicy) jako JSON,
 *               z numerem wersji – zapis z nieaktualną wersją jest odrzucany (ochrona przed nadpisaniem),
 *  - historia:  kto, co i kiedy zrobił,
 *  - ustawienia: ustawienia administratora; sekrety zaszyfrowane AES-GCM kluczem z sekretu KLUCZ_GLOWNY,
 *  - pamiec:    pamięć podręczna z terminem ważności (token Varmero, odczyty skanów),
 *  - blokady:   krótkie blokady zapisu (dwie osoby naraz, podwójne kliknięcie).
 */
import { kontekst } from './kontekst.js';
import { KOLUMNY_URUCHOMIEN, KOLUMNY_INWESTYCJI, KOLUMNY_INSTALATOROW, KOLUMNY_UZYTKOWNIKOW } from './konfig.js';
import { BladAplikacji, terazISO } from './narzedzia.js';

export const TABELE = {
  uruchomienia: { kolumny: KOLUMNY_URUCHOMIEN, klucz: 'id' },
  inwestycje: { kolumny: KOLUMNY_INWESTYCJI, klucz: 'id' },
  instalatorzy: { kolumny: KOLUMNY_INSTALATOROW, klucz: 'id' },
  uzytkownicy: { kolumny: KOLUMNY_UZYTKOWNIKOW, klucz: 'email' }
};

const SCHEMAT = [
  'CREATE TABLE IF NOT EXISTS rekordy (tabela TEXT NOT NULL, klucz TEXT NOT NULL, dane TEXT NOT NULL, wersja INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (tabela, klucz))',
  'CREATE TABLE IF NOT EXISTS historia (id INTEGER PRIMARY KEY AUTOINCREMENT, czas TEXT, kto TEXT, akcja TEXT, obiekt TEXT, wynik TEXT, szczegoly TEXT)',
  'CREATE TABLE IF NOT EXISTS ustawienia (nazwa TEXT PRIMARY KEY, wartosc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS pamiec (klucz TEXT PRIMARY KEY, wartosc TEXT NOT NULL, wygasa INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS blokady (nazwa TEXT PRIMARY KEY, kto TEXT, wygasa INTEGER NOT NULL)'
];
const gotowe = new WeakSet();

export async function baza() {
  const k = kontekst();
  if (!k.db) throw new BladAplikacji('Serwer nie ma podłączonej bazy danych (D1).', 'brak_konfiguracji');
  if (!gotowe.has(k.db)) {
    await k.db.batch(SCHEMAT.map((s) => k.db.prepare(s)));
    gotowe.add(k.db);
  }
  return k.db;
}

const konflikt = () => new BladAplikacji('Ktoś inny zmienił ten wpis w międzyczasie. Odśwież widok i wprowadź zmianę jeszcze raz.', 'konflikt');

/* ---------- rekordy ---------- */

/** Wszystkie rekordy tabeli (w kolejności dodania); w jednym wywołaniu czytane raz. */
export async function wczytajTabele(nazwa) {
  const k = kontekst();
  if (k.tabele[nazwa]) return k.tabele[nazwa];
  const db = await baza();
  const { results } = await db.prepare('SELECT dane, wersja FROM rekordy WHERE tabela = ? ORDER BY rowid').bind(nazwa).all();
  const lista = results.map((r) => { const o = JSON.parse(r.dane); o.wersja = String(r.wersja); return o; });
  k.tabele[nazwa] = lista;
  return lista;
}

export async function znajdzRekord(nazwa, wartoscKlucza) {
  const klucz = TABELE[nazwa].klucz;
  const s = String(wartoscKlucza);
  return (await wczytajTabele(nazwa)).find((r) => String(r[klucz]) === s) || null;
}

export function wyczyscPamiecTabel() {
  kontekst().tabele = {};
}

function wartoscPola(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'tak' : 'nie';
  return String(v);
}

function scalRekord(def, istniejacy, zmiany, kto) {
  const rekord = istniejacy ? { ...istniejacy } : {};
  Object.keys(zmiany).forEach((k) => { if (k.charAt(0) !== '_') rekord[k] = zmiany[k]; });
  const teraz = terazISO();
  if (def.kolumny.includes('zmieniono')) rekord.zmieniono = teraz;
  if (def.kolumny.includes('zmienil') && kto) rekord.zmienil = kto;
  if (def.kolumny.includes('utworzono') && !rekord.utworzono) rekord.utworzono = teraz;
  rekord.wersja = String((parseInt(istniejacy && istniejacy.wersja, 10) || 0) + 1);
  def.kolumny.forEach((k) => { if (k !== 'wersja') rekord[k] = wartoscPola(rekord[k]); });
  return rekord;
}

function daneDoZapisu(def, rekord) {
  const o = {};
  def.kolumny.forEach((k) => { if (k !== 'wersja') o[k] = rekord[k]; });
  return JSON.stringify(o);
}

/**
 * Zapis (wstawienie albo aktualizacja) rekordu.
 * - opcje.oczekiwanaWersja: gdy podana i różna od zapisanej -> błąd konfliktu,
 * - aktualizowane są tylko pola przekazane w `zmiany` (reszta rekordu bez zmian),
 * - zapis jest warunkowy (UPDATE … WHERE wersja = poprzednia), więc równoległa zmiana nie przepadnie.
 */
export async function zapiszRekord(nazwa, zmiany, kto, opcje = {}) {
  const def = TABELE[nazwa];
  const klucz = String(zmiany[def.klucz] == null ? '' : zmiany[def.klucz]);
  if (!klucz) throw new Error('Zapis rekordu bez klucza (' + nazwa + ').');
  const istniejacy = await znajdzRekord(nazwa, klucz);
  if (istniejacy && opcje.oczekiwanaWersja != null && String(istniejacy.wersja || '0') !== String(opcje.oczekiwanaWersja)) throw konflikt();
  const rekord = scalRekord(def, istniejacy, zmiany, kto);
  const db = await baza();
  const wersja = parseInt(rekord.wersja, 10);
  if (istniejacy) {
    const r = await db.prepare('UPDATE rekordy SET dane = ?, wersja = ? WHERE tabela = ? AND klucz = ? AND wersja = ?')
      .bind(daneDoZapisu(def, rekord), wersja, nazwa, klucz, parseInt(istniejacy.wersja, 10) || 0).run();
    if (!r.meta || !r.meta.changes) throw konflikt();
    const lista = kontekst().tabele[nazwa];
    if (lista) { const i = lista.indexOf(istniejacy); if (i >= 0) lista[i] = rekord; }
  } else {
    try {
      await db.prepare('INSERT INTO rekordy (tabela, klucz, dane, wersja) VALUES (?, ?, ?, ?)').bind(nazwa, klucz, daneDoZapisu(def, rekord), wersja).run();
    } catch (e) {
      if (/UNIQUE|constraint/i.test(String(e && e.message))) throw konflikt();
      throw e;
    }
    const lista = kontekst().tabele[nazwa];
    if (lista) lista.push(rekord);
  }
  return rekord;
}

/** Zapis wielu rekordów naraz (synchronizacja statusów, rozliczenia). Wywoływać pod blokadą. */
export async function zapiszRekordyHurtem(nazwa, listaZmian, kto) {
  if (!listaZmian.length) return 0;
  const def = TABELE[nazwa];
  const wszystkie = await wczytajTabele(nazwa);
  const poKluczu = new Map(wszystkie.map((r, i) => [String(r[def.klucz]), i]));
  const wiersze = [];
  for (const zmiany of listaZmian) {
    const klucz = String(zmiany[def.klucz]);
    const i = poKluczu.has(klucz) ? poKluczu.get(klucz) : -1;
    const rekord = scalRekord(def, i >= 0 ? wszystkie[i] : null, zmiany, kto);
    if (i >= 0) wszystkie[i] = rekord; else { poKluczu.set(klucz, wszystkie.length); wszystkie.push(rekord); }
    wiersze.push([klucz, daneDoZapisu(def, rekord), parseInt(rekord.wersja, 10)]);
  }
  const db = await baza();
  const zapytania = [];
  for (let i = 0; i < wiersze.length; i += 20) {   // D1: do 100 parametrów w zapytaniu
    const porcja = wiersze.slice(i, i + 20);
    const sql = 'INSERT INTO rekordy (tabela, klucz, dane, wersja) VALUES ' + porcja.map(() => '(?, ?, ?, ?)').join(', ') +
      ' ON CONFLICT (tabela, klucz) DO UPDATE SET dane = excluded.dane, wersja = excluded.wersja';
    zapytania.push(db.prepare(sql).bind(...porcja.flatMap((w) => [nazwa, w[0], w[1], w[2]])));
  }
  for (let i = 0; i < zapytania.length; i += 50) await db.batch(zapytania.slice(i, i + 50));
  return listaZmian.length;
}

export async function usunRekord(nazwa, wartoscKlucza) {
  const db = await baza();
  const r = await db.prepare('DELETE FROM rekordy WHERE tabela = ? AND klucz = ?').bind(nazwa, String(wartoscKlucza)).run();
  delete kontekst().tabele[nazwa];
  return !!(r.meta && r.meta.changes);
}

/* ---------- blokady ---------- */

/** Zajmuje blokadę `nazwa` na `sekund`. Zwraca znak zajęcia albo null, gdy zajęta przez kogoś innego. */
export async function zajmij(nazwa, sekund) {
  const db = await baza();
  const znak = crypto.randomUUID();
  const teraz = Date.now();
  const r = await db.prepare('INSERT INTO blokady (nazwa, kto, wygasa) VALUES (?, ?, ?) ON CONFLICT (nazwa) DO UPDATE SET kto = excluded.kto, wygasa = excluded.wygasa WHERE blokady.wygasa < ?')
    .bind(nazwa, znak, teraz + sekund * 1000, teraz).run();
  return r.meta && r.meta.changes ? znak : null;
}

export async function zwolnij(nazwa, znak) {
  const db = await baza();
  await db.prepare('DELETE FROM blokady WHERE nazwa = ? AND kto = ?').bind(nazwa, znak).run();
}

/** Wykonuje funkcję pod blokadą rejestru – chroni przed równoczesnymi zapisami dwóch osób. */
export async function zBlokada(fn, nazwa = 'rejestr') {
  const k = kontekst();
  if (k.blokady[nazwa]) return fn();
  const koniec = Date.now() + 15000;
  let znak = null;
  while (!(znak = await zajmij(nazwa, 60))) {
    if (Date.now() > koniec) throw new BladAplikacji('Inna osoba właśnie zapisuje dane. Spróbuj ponownie za chwilę.', 'zajete');
    await new Promise((r) => setTimeout(r, 300));
  }
  k.blokady[nazwa] = true;
  k.tabele = {};   // pod blokadą zawsze czytamy świeży stan
  try {
    return await fn();
  } finally {
    k.blokady[nazwa] = false;
    await zwolnij(nazwa, znak);
  }
}

/* ---------- historia ---------- */

/** Wpis do historii operacji (kto, co, kiedy, z jakim wynikiem). Nigdy nie zapisuje sekretów. */
export async function zapiszHistorie(kto, akcja, obiekt, wynik, szczegoly) {
  try {
    let tekst = szczegoly == null ? '' : (typeof szczegoly === 'string' ? szczegoly : JSON.stringify(szczegoly));
    if (tekst.length > 20000) tekst = tekst.slice(0, 20000) + '…';
    const db = await baza();
    await db.prepare('INSERT INTO historia (czas, kto, akcja, obiekt, wynik, szczegoly) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(terazISO(), kto || '', akcja, obiekt || '', wynik || 'ok', tekst).run();
  } catch (e) {
    console.error('Nie udało się zapisać historii: ' + e);
  }
}

export async function ostatniaHistoria(ile) {
  const db = await baza();
  const { results } = await db.prepare('SELECT czas, kto, akcja, obiekt, wynik, szczegoly FROM historia ORDER BY id DESC LIMIT ?').bind(Math.min(ile || 300, 2000)).all();
  return results;
}

/* ---------- szyfrowanie sekretów ---------- */

async function kluczPochodny(etykieta, algorytm, uzycia) {
  const k = kontekst();
  const pamiec = '_klucz_' + etykieta;
  if (k[pamiec]) return k[pamiec];
  const glowny = String(k.env.KLUCZ_GLOWNY || '');
  if (glowny.length < 32) {
    throw new BladAplikacji('Serwer nie ma ustawionego klucza szyfrującego (sekret KLUCZ_GLOWNY). Administrator techniczny musi go dodać.', 'brak_konfiguracji');
  }
  const surowy = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(etykieta + '|' + glowny));
  k[pamiec] = await crypto.subtle.importKey('raw', surowy, algorytm, false, uzycia);
  return k[pamiec];
}

export const kluczSesji = () => kluczPochodny('varmero-sesja', { name: 'HMAC', hash: 'SHA-256' }, ['sign', 'verify']);
const kluczSzyfru = () => kluczPochodny('varmero-sekrety', 'AES-GCM', ['encrypt', 'decrypt']);

export async function zaszyfruj(tekst) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const szyfr = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kluczSzyfru(), new TextEncoder().encode(String(tekst))));
  return 'v1:' + Buffer.from(iv).toString('base64') + ':' + Buffer.from(szyfr).toString('base64');
}

export async function odszyfruj(s) {
  const [w, iv, dane] = String(s || '').split(':');
  if (w !== 'v1' || !iv || !dane) return '';
  try {
    const jawny = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv, 'base64') }, await kluczSzyfru(), Buffer.from(dane, 'base64'));
    return new TextDecoder().decode(jawny);
  } catch (e) {
    throw new BladAplikacji('Nie udało się odczytać zapisanego sekretu (zmieniony klucz serwera?). Wpisz go ponownie w ustawieniach.', 'brak_konfiguracji');
  }
}

/* ---------- ustawienia ---------- */

export const USTAWIENIA_JAWNE = ['OEM_EMAIL', 'OEM_OSOBA', 'NOTATKA', 'NOTATKA_WEWN', 'FOLDER_ID', 'NADAWCA_NAZWA'];
export const USTAWIENIA_TAJNE = ['VARMERO_EMAIL', 'VARMERO_PASSWORD', 'ANTHROPIC_API_KEY'];
const USTAWIENIA_WEWNETRZNE = ['OSTATNIA_SYNCHRONIZACJA'];

async function wszystkieUstawienia() {
  const k = kontekst();
  if (k.ustawienia) return k.ustawienia;
  const db = await baza();
  const { results } = await db.prepare('SELECT nazwa, wartosc FROM ustawienia').all();
  k.ustawienia = Object.fromEntries(results.map((r) => [r.nazwa, r.wartosc]));
  return k.ustawienia;
}

export async function ustawienie(nazwa, domyslnie) {
  const u = await wszystkieUstawienia();
  let v = u[nazwa];
  if (v != null && v !== '' && USTAWIENIA_TAJNE.includes(nazwa)) v = await odszyfruj(v);
  return v == null || v === '' ? (domyslnie === undefined ? '' : domyslnie) : v;
}

export async function czyUstawione(nazwa) {
  const u = await wszystkieUstawienia();
  return !!u[nazwa];
}

export async function zapiszUstawienie(nazwa, wartosc) {
  if (![...USTAWIENIA_JAWNE, ...USTAWIENIA_TAJNE, ...USTAWIENIA_WEWNETRZNE].includes(nazwa)) {
    throw new BladAplikacji('Nieznane ustawienie: ' + nazwa, 'zle_dane');
  }
  const db = await baza();
  const u = await wszystkieUstawienia();
  if (wartosc === '' || wartosc == null) {
    await db.prepare('DELETE FROM ustawienia WHERE nazwa = ?').bind(nazwa).run();
    delete u[nazwa];
    return;
  }
  const zapis = USTAWIENIA_TAJNE.includes(nazwa) ? await zaszyfruj(String(wartosc)) : String(wartosc);
  await db.prepare('INSERT INTO ustawienia (nazwa, wartosc) VALUES (?, ?) ON CONFLICT (nazwa) DO UPDATE SET wartosc = excluded.wartosc').bind(nazwa, zapis).run();
  u[nazwa] = zapis;
}

/* ---------- pamięć podręczna ---------- */

export async function pamiecPobierz(klucz) {
  const db = await baza();
  const r = await db.prepare('SELECT wartosc, wygasa FROM pamiec WHERE klucz = ?').bind(klucz).first();
  if (!r || r.wygasa < Date.now()) return null;
  return r.wartosc;
}

export async function pamiecZapisz(klucz, wartosc, sekund) {
  const db = await baza();
  await db.prepare('INSERT INTO pamiec (klucz, wartosc, wygasa) VALUES (?, ?, ?) ON CONFLICT (klucz) DO UPDATE SET wartosc = excluded.wartosc, wygasa = excluded.wygasa')
    .bind(klucz, String(wartosc), Date.now() + sekund * 1000).run();
}

export async function pamiecUsun(klucz) {
  const db = await baza();
  await db.prepare('DELETE FROM pamiec WHERE klucz = ?').bind(klucz).run();
}

/** Sprzątanie: przeterminowana pamięć i blokady, bardzo stara historia (zostaje 50 000 ostatnich wpisów). */
export async function sprzatnij() {
  const db = await baza();
  const teraz = Date.now();
  await db.batch([
    db.prepare('DELETE FROM pamiec WHERE wygasa < ?').bind(teraz),
    db.prepare('DELETE FROM blokady WHERE wygasa < ?').bind(teraz),
    db.prepare('DELETE FROM historia WHERE id < (SELECT MAX(id) - 50000 FROM historia)')
  ]);
}

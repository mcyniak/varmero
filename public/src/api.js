// Połączenie z serwerem aplikacji (Cloudflare Worker). Zapytania: POST text/plain (bez preflight CORS).
import { KONFIG } from '../config.js';
import { tokenTeraz, tokenGoogle, zapomnijToken, wylogujGoogle } from './google.js';

const KLUCZ_SESJI = 'varmero.sesja';
let sesja = localStorage.getItem(KLUCZ_SESJI) || '';
const sluchaczeWylogowania = [];

// Czynności na Dysku i w tabelach Google – serwer wykonuje je uprawnieniami zalogowanego pracownika.
const AKCJE_GOOGLE = new Set([
  'protokol.zarejestruj', 'protokol.wyslij', 'protokol.pobierz', 'protokol.rozpoznajInstalatora',
  'wpis.zapiszWTabeli', 'wpis.kandydaciWierszy', 'zestawienie.dane',
  'inwestycje.karty', 'inwestycje.struktura', 'inwestycje.zapisz', 'inwestycje.przygotujKolumne', 'ustawienia.zapisz'
]);

export class BladApi extends Error {
  constructor(komunikat, kod, szczegoly) { super(komunikat); this.kod = kod || 'blad'; this.szczegoly = szczegoly || null; }
}

export function ustawSesje(s) {
  sesja = s || '';
  if (sesja) localStorage.setItem(KLUCZ_SESJI, sesja); else localStorage.removeItem(KLUCZ_SESJI);
}

export function jestSesja() { return !!sesja; }

export function poWylogowaniu(fn) { sluchaczeWylogowania.push(fn); }

export function wyloguj(powod) {
  ustawSesje('');
  wylogujGoogle();
  sluchaczeWylogowania.forEach((f) => f(powod));
}

async function tokenDla(akcja) {
  if (!AKCJE_GOOGLE.has(akcja)) return undefined;
  try {
    return tokenTeraz() || await tokenGoogle();
  } catch (e) {
    throw new BladApi('Ta czynność wymaga połączenia z Google (Dysk i tabele): ' + e.message, 'google');
  }
}

export async function api(akcja, dane = {}, ponowienie = false) {
  const google = await tokenDla(akcja);
  let r;
  try {
    r = await fetch(KONFIG.API, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ akcja, sesja, dane, google })
    });
  } catch (e) {
    throw new BladApi('Brak połączenia z serwerem aplikacji. Sprawdź Internet i spróbuj ponownie.', 'siec');
  }
  let j;
  try { j = await r.json(); } catch (e) { throw new BladApi('Serwer aplikacji nie odpowiada poprawnie (kod ' + r.status + '). Spróbuj ponownie za chwilę.', 'siec'); }
  if (!j.ok) {
    if (j.kod === 'google_token' && !ponowienie && AKCJE_GOOGLE.has(akcja)) {
      zapomnijToken();   // token wygasł albo odwołany – nowy (okienko Google mignie) i jedna ponowna próba
      return api(akcja, dane, true);
    }
    if (j.kod === 'sesja' || (j.kod === 'brak_dostepu' && akcja !== 'logowanie' && /już dostępu/.test(j.blad || ''))) wyloguj(j.blad);
    throw new BladApi(j.blad || 'Nieznany błąd.', j.kod, j.szczegoly);
  }
  return j.wynik;
}

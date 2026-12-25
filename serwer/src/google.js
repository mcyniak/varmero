/**
 * Google Sheets i Drive przez REST – zawsze tokenem ZALOGOWANEGO PRACOWNIKA (jego uprawnienia).
 * Token przychodzi z przeglądarki przy czynnościach, które go wymagają; serwer go nie zapisuje.
 */
import { kontekst, pobierz } from './kontekst.js';
import { BladAplikacji } from './narzedzia.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const MIME_FOLDER = 'application/vnd.google-apps.folder';

export const BRAK_ARKUSZA = 'Nie mam dostępu do tego arkusza Google. Twoje konto Google musi mieć prawo edycji tej tabeli.';
export const BRAK_FOLDERU = 'Brak dostępu do folderu na protokoły na Dysku Google. Sprawdź link do folderu i uprawnienia.';

export function tokenGoogle() {
  const t = kontekst().google;
  if (!t) throw new BladAplikacji('Ta czynność wymaga połączenia z Google (Dysk i tabele). Zaloguj się ponownie do Google.', 'google_token');
  return t;
}

async function zapytanie(url, init = {}, bledy = {}) {
  const odp = await pobierz(url, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + tokenGoogle() } });
  if (odp.status === 401) throw new BladAplikacji('Połączenie z Google wygasło – zaloguj się ponownie.', 'google_token');
  if (!odp.ok) {
    let opis = '';
    try { const j = await odp.json(); opis = (j.error && j.error.message) || ''; } catch (e) { /* bez treści */ }
    if (odp.status === 403 && /scope|insufficient/i.test(opis)) {
      throw new BladAplikacji('Brak zgody na dostęp do Dysku Google. Wyloguj się i zaloguj ponownie, zaznaczając dostęp do Dysku.', 'google_token');
    }
    if ((odp.status === 403 || odp.status === 404) && bledy.dostep) throw new BladAplikacji(bledy.dostep, bledy.kod || 'arkusz_dostep');
    if (odp.status === 400 && bledy.zakres && /range|parse/i.test(opis)) throw new BladAplikacji(bledy.zakres, 'arkusz');
    if ((odp.status === 400 || odp.status === 403) && bledy.chroniona && /chronion|protected/i.test(opis)) throw new BladAplikacji(bledy.chroniona, 'arkusz_chroniony');
    if (odp.status === 429) throw new BladAplikacji('Google chwilowo ogranicza liczbę zapytań. Spróbuj ponownie za minutę.', 'google');
    throw new BladAplikacji('Google odrzucił zapytanie (kod ' + odp.status + (opis ? ': ' + opis.slice(0, 200) : '') + ').', 'google');
  }
  return odp;
}

/* ---------- arkusze ---------- */

/** Zakres A1 z nazwą karty w apostrofach: 'pompy ciepła'!H5 */
export function zakresKarty(karta, a1) {
  return "'" + String(karta).replace(/'/g, "''") + "'" + (a1 ? '!' + a1 : '');
}

export async function metaArkusza(id) {
  const pola = 'properties.title,sheets.properties(title,gridProperties(rowCount,columnCount))';
  const j = await (await zapytanie(SHEETS + encodeURIComponent(id) + '?fields=' + encodeURIComponent(pola), {}, { dostep: BRAK_ARKUSZA })).json();
  return {
    nazwa: (j.properties && j.properties.title) || '',
    karty: (j.sheets || []).map((s) => ({ nazwa: s.properties.title, wiersze: (s.properties.gridProperties || {}).rowCount || 0, kolumny: (s.properties.gridProperties || {}).columnCount || 0 }))
  };
}

/**
 * Wartości kilku zakresów naraz. render: FORMATTED_VALUE (jak widać w arkuszu) albo FORMULA.
 * Zwraca tablicę wierszy dla każdego zakresu (Google obcina puste końcówki wierszy i kolumn).
 */
export async function wartosci(id, zakresy, render = 'FORMATTED_VALUE', bledy = {}) {
  const p = new URLSearchParams({ valueRenderOption: render, majorDimension: 'ROWS' });
  zakresy.forEach((z) => p.append('ranges', z));
  const j = await (await zapytanie(SHEETS + encodeURIComponent(id) + '/values:batchGet?' + p, {}, { dostep: BRAK_ARKUSZA, ...bledy })).json();
  return zakresy.map((_, i) => ((j.valueRanges || [])[i] || {}).values || []);
}

/** Wpisuje tekst do jednej komórki dokładnie tak, jak jest (RAW – bez zamiany na datę czy liczbę). */
export async function zapiszKomorke(id, zakres, tekst) {
  await zapytanie(SHEETS + encodeURIComponent(id) + '/values/' + encodeURIComponent(zakres) + '?valueInputOption=RAW', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ range: zakres, majorDimension: 'ROWS', values: [[tekst]] })
  }, {
    dostep: BRAK_ARKUSZA,
    chroniona: 'Komórka ' + zakres + ' jest w tabeli chroniona – Twoje konto Google nie może jej zmienić, w tabeli nic nie zmieniono. ' +
      'Poproś osobę, która zarządza tabelą, o dopisanie Cię do chronionego zakresu (w arkuszu: Dane → Chroń arkusze i zakresy) ' +
      'albo o zdjęcie ochrony z tej kolumny, a potem spróbuj ponownie.'
  });
}

/* ---------- Dysk ---------- */

const cudzyslow = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Metadane pliku/folderu albo null, gdy nie istnieje lub brak dostępu. */
export async function metaPliku(id) {
  const odp = await pobierz(DRIVE + '/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=id,name,mimeType,trashed,webViewLink', { headers: { Authorization: 'Bearer ' + tokenGoogle() } });
  if (odp.status === 401) throw new BladAplikacji('Połączenie z Google wygasło – zaloguj się ponownie.', 'google_token');
  if (odp.status === 403 || odp.status === 404) return null;
  if (!odp.ok) throw new BladAplikacji('Google Drive odrzucił zapytanie (kod ' + odp.status + ').', 'google');
  const j = await odp.json();
  return j.trashed ? null : j;
}

export async function czyFolder(id) {
  const m = await metaPliku(id);
  return !!(m && m.mimeType === MIME_FOLDER);
}

async function szukajWFolderze(rodzic, nazwa, folder) {
  const q = `'${cudzyslow(rodzic)}' in parents and name = '${cudzyslow(nazwa)}' and trashed = false and mimeType ${folder ? '=' : '!='} '${MIME_FOLDER}'`;
  const p = new URLSearchParams({ q, fields: 'files(id,name)', pageSize: '10', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives' });
  const j = await (await zapytanie(DRIVE + '?' + p, {}, { dostep: BRAK_FOLDERU, kod: 'brak_konfiguracji' })).json();
  return j.files || [];
}

/** Wszystkie podfoldery folderu: [{ id, name }]. */
export async function podfoldery(rodzic) {
  const q = `'${cudzyslow(rodzic)}' in parents and trashed = false and mimeType = '${MIME_FOLDER}'`;
  const wynik = [];
  let strona = '';
  do {
    const p = new URLSearchParams({ q, fields: 'nextPageToken,files(id,name)', pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives' });
    if (strona) p.set('pageToken', strona);
    const j = await (await zapytanie(DRIVE + '?' + p, {}, { dostep: BRAK_FOLDERU, kod: 'brak_konfiguracji' })).json();
    wynik.push(...(j.files || []));
    strona = j.nextPageToken || '';
  } while (strona && wynik.length < 5000);
  return wynik;
}

/** Podfolder o tej nazwie (istniejący albo nowy). */
export async function podfolder(rodzic, nazwa) {
  const jest = await szukajWFolderze(rodzic, nazwa, true);
  if (jest.length) return jest[0].id;
  const j = await (await zapytanie(DRIVE + '?supportsAllDrives=true&fields=id', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nazwa, mimeType: MIME_FOLDER, parents: [rodzic] })
  }, { dostep: BRAK_FOLDERU, kod: 'brak_konfiguracji' })).json();
  return j.id;
}

export async function plikIstnieje(rodzic, nazwa) {
  return (await szukajWFolderze(rodzic, nazwa, false)).length > 0;
}

/** Nowy plik w folderze (wysyłka multipart/related – metadane + treść jednym zapytaniem). */
export async function utworzPlik(rodzic, nazwa, bajty, typ) {
  const granica = 'varmero' + crypto.randomUUID().replace(/-/g, '');
  const meta = JSON.stringify({ name: nazwa, mimeType: typ, parents: [rodzic] });
  const cialo = new Blob([
    `--${granica}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${granica}\r\nContent-Type: ${typ}\r\n\r\n`,
    bajty,
    `\r\n--${granica}--`
  ]);
  return (await zapytanie(UPLOAD + '?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + granica }, body: cialo
  }, { dostep: BRAK_FOLDERU, kod: 'brak_konfiguracji' })).json();
}

export async function pobierzPlik(id) {
  const odp = await zapytanie(DRIVE + '/' + encodeURIComponent(id) + '?alt=media&supportsAllDrives=true', {}, {
    dostep: 'Nie mam dostępu do pliku protokołu na Dysku (plik usunięty albo brak uprawnień Twojego konta).', kod: 'zle_dane'
  });
  return new Uint8Array(await odp.arrayBuffer());
}

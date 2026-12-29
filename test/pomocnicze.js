// Wspólne przygotowanie testów: serwer aplikacji (Worker) w Node, baza w pamięci, atrapy usług.
// Wszystkie dane są FIKCYJNE (repozytorium jest publiczne).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import worker from '../serwer/src/index.js';
import { utworzD1 } from '../dev/d1.js';
import { atrapaVarmero, atrapaTokeninfo, atrapaClaude, atrapaGoogle, polacz } from '../dev/atrapy.js';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';

export function zadanie(o) {
  return {
    taskTypeKey: o.typ || 'tt_start', taskStatusKey: o.status || 'ts_assigned', titleKey: 't_title_first_start',
    deviceId: o.deviceId, deviceSerialNumber: o.snW, outdoorUnitSerialNumber: o.snZ, id: o.id, systemNumber: o.nr,
    address: { street: o.ulica, houseNumber: o.numer, postCode: o.kod || '99-999', city: o.gmina, country: 'Polska', voivodeship: 'Testowe' },
    files: o.pliki || [], notes: o.notes || null, internalNotes: null, comments: o.komentarze || [], repairCodes: null,
    creationDate: o.utworzono || '2026-11-0' + (o.id.length % 9) + 'T10:00:00Z', dateOfChange: '2026-12-01T10:00:00Z', whoChanged: 'ServiceAccount'
  };
}

export const ZLECENIA = [
  zadanie({ id: 't1', nr: 'U/2026/11/01/1', deviceId: 'd1', snW: '1111222233', snZ: '7X000001', gmina: 'Testowo', ulica: 'Dolna Wieś', numer: '21A' }),
  zadanie({ id: 't2', nr: 'U/2026/11/01/2', deviceId: 'd2', snW: '1111222244', snZ: '7X000002', gmina: 'Testowo', ulica: 'Dolna Wieś', numer: '12', status: 'ts_inprogress' }),
  zadanie({ id: 't3', nr: 'U/2026/11/02/1', deviceId: 'd3', snW: '1111222255', snZ: '7X000003', gmina: 'Testowo ', ulica: 'Lipowa', numer: '5', status: 'ts_completed', pliki: [{ fileName: 'Lipowa 5.pdf', creationDate: '2026-11-20T10:00:00Z', whoCreated: 'ktos@flexipowergroup.pl', downloadLink: '' }] }),
  zadanie({ id: 't4', nr: 'U/2026/11/02/2', deviceId: 'd4', snW: '1111222266', snZ: '7X000004', gmina: 'TESTOWO', ulica: 'Lipowa', numer: '7', status: 'ts_closed', komentarze: [JSON.stringify({ content: 'bez uwag', createdAt: '2026-12-01T10:00:00Z', createdBy: 'osoba@oem.test' })] }),
  zadanie({ id: 't5', nr: 'N/2026/11/03/1', deviceId: 'd1', snW: '1111222233', snZ: '7X000001', gmina: 'Testowo', ulica: 'Dolna Wieś', numer: '21A', typ: 'tt_service' }),
  zadanie({ id: 't6', nr: 'U/2026/11/04/1', deviceId: 'd6', snW: '1111222277', snZ: '7X000006', gmina: 'Innowo', ulica: 'Górki', numer: '21a' }),
  zadanie({ id: 't7', nr: 'U/2026/11/05/1', deviceId: 'd7', snW: '1111222288', snZ: '7X000007', gmina: 'Testowo', ulica: 'Polna', numer: '3', status: 'ts_inprogress', komentarze: [JSON.stringify({ content: 'brak podłączenia do Internetu', createdAt: '2026-12-02T10:00:00Z', createdBy: 'osoba@oem.test' })] })
];

const teraz = () => String(Math.floor(Date.now() / 1000) - 300);
export const URZADZENIA = {
  d1: { id: 'd1', serialNumber: '1111222233', name: 'VPM9020', monitoringConsent: true, remoteAccessConsent: true, timestamps: { statuses_sens: teraz() }, servicePassword: 'NIE-POWINNO-WYCIEC' },
  d2: { id: 'd2', serialNumber: '1111222244', name: 'VPM9012', monitoringConsent: false, remoteAccessConsent: false, timestamps: {} },
  d6: { id: 'd6', serialNumber: '1111222277', name: 'VPM9008', timestamps: { statuses_sens: teraz() } }
};
export const REJESTRACJE = {
  d1: { firstName: 'Jan', lastName: 'Kowalski', deviceId: 'd1', installationAddress: {} },
  d2: { firstName: 'Anna', lastName: 'Nowak', deviceId: 'd2', installationAddress: {} }
};

/** Minimalny poprawny PDF (treść nieistotna – odczyt jest z atrapy po skrócie pliku). */
export function pdf(tekst) {
  return Buffer.from('%PDF-1.4\n% ' + tekst + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
}

export function pole(w, p = 'pewne', s = 1) { return { wartosc: w, pewnosc: w == null ? 'puste' : p, strona: s }; }
const k = (zazn, s = 1) => ({ stan: zazn ? 'zaznaczone' : 'puste', strona: s });
const tn = (o, s = 3) => ({ odpowiedz: o, strona: s });

/** Poprawny odczyt protokołu dla zlecenia t1 (fikcyjny klient). */
export function odczytPoprawny(zmiany = {}) {
  const lista = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10', 'f1', 'f2', 'f3', 'f5', 'h2', 'h4', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8']
    .map((id) => ({ id, odpowiedz: 'tak', strona: id[0] === 'e' ? 3 : 4 }));
  lista.push({ id: 'f4', odpowiedz: 'brak', strona: 4 }, { id: 'h1', odpowiedz: 'brak', strona: 4 }, { id: 'h3', odpowiedz: 'nie', strona: 4 });
  return Object.assign({
    strony: [
      { numer: 1, rodzaj: 'dane', kod_wzoru: null, czytelnosc: 'dobra' },
      { numer: 2, rodzaj: 'konfiguracja', kod_wzoru: 'PU/VPM/06/2025/V1', czytelnosc: 'dobra' },
      { numer: 3, rodzaj: 'lista_elektryka', kod_wzoru: 'PU/VPM/12/2025/V1', czytelnosc: 'dobra' },
      { numer: 4, rodzaj: 'lista_montaz', kod_wzoru: 'PU/VPM/12/2025/V1', czytelnosc: 'dobra' },
      { numer: 5, rodzaj: 'zgody', kod_wzoru: null, czytelnosc: 'dobra' }
    ],
    klient: pole('Jan Kowalski'), telefon: pole('600 000 000'), email: pole('jan@example.com'),
    kod_pocztowy: pole('99-999'), miejscowosc: pole('Testowo'), ulica_nr: pole('Dolna Wieś 21A'),
    jednostka_zewnetrzna: { VPM9008: k(false), VPM9012: k(false), VPM9020: k(true) },
    numery_seryjne_zewnetrzne: [pole('7X000001'), pole(null)],
    jednostka_wewnetrzna: { eBOX: k(true), kBOX: k(false), hBOX: k(false) },
    numer_seryjny_wewnetrzny: pole('1111222233'),
    czynnik: { woda: k(false), glikol: k(true) }, punkt_zamarzania: pole('-15'),
    tryby: { co: k(true), cwu: k(true), chlodzenie: k(false) },
    konfiguracja_liczba_zaznaczen: 12,
    lista_kontrolna: lista,
    pomiary_napiec: { wpisane: true, wartosci: 'L1-L2 381 V', strona: 3 },
    uwagi: pole(null, 'puste', 3), uwagi_brak_internetu: false,
    data_przekazania: pole('04.05.26', 'pewne', 3), przekazanie_tak_nie: tn('tak'),
    podpis_uzytkownika: { stan: 'jest', strona: 3 }, podpis_serwisu: { stan: 'jest', strona: 3 },
    podpis_serwisu_tekst: pole('Sołtys Grzegorz', 'niepewne', 3),
    zgody: { zdalny_dostep: tn('tak', 5), monitorowanie: tn('tak', 5), email: tn('tak', 5), sms: tn('tak', 5), push: tn('nie', 5), marketing: tn('nie', 5) },
    ankieta_data_miejsce: pole('04.05.26 Testowo', 'pewne', 5), podpis_ankiety: { stan: 'jest', strona: 5 },
    inne_uwagi_czytajacego: null
  }, zmiany);
}

/** Arkusz inwestycji „Testowo 2026” – układ jak w tabelach montażowych (nagłówek w w. 1, dane od w. 3). */
export function arkuszInwestycji() {
  const nag = ['Odbiór', 'LP', 'Gmina', 'Imię i Nazwisko', 'Adres', 'Nr telefonu', 'model pompy',
    { f: '=VSTACK("Varmero · instalator i odbiór";MAP($E2:$E;LAMBDA(a;"")))', v: 'Varmero · instalator i odbiór' }];
  return {
    nazwa: 'Testowo 2026 - tab. montażowa', karty: [
      { nazwa: 'PV', komorki: [['coś innego']] },
      {
        nazwa: 'pompy ciepła', komorki: [
          nag,
          ['', '', '', 'klucz_klienta', 'klucz_adresu', '', '', ''],
          ['', '1', 'Testowo', 'Jan i Maria Kowalscy', 'Dolna Wieś, 21A', '600000000', 'VPM9020', ''],
          ['', '2', 'Testowo', 'Anna Nowak', 'Dolna Wieś 12', '', 'VPM9012', ''],
          ['', '3', 'Testowo', 'Piotr Zieliński', 'Testowo, Lipowa 5', '', 'VPM9012', 'Ręczny wpis biura'],
          ['', '4', 'Testowo', 'Ewa Wiśniewska', 'Testowo, Lipowa 7', '', 'VPM9008', ''],
          ['', '5', 'Testowo', 'Adam Mazur', 'Polna 3', '', 'VPM9012', '']
        ]
      }
    ]
  };
}

export const ARKUSZ = 'ARKUSZTESTOWO000000000000000';
export const FOLDER = 'FOLDERTESTOWY0000000000001';

export async function przygotuj(opcje = {}) {
  const katalog = fs.mkdtempSync(path.join(os.tmpdir(), 'varmero-test-'));
  const katalogArkuszy = path.join(katalog, 'arkusze');
  fs.mkdirSync(katalogArkuszy, { recursive: true });
  fs.writeFileSync(path.join(katalogArkuszy, ARKUSZ + '.json'), JSON.stringify(arkuszInwestycji()));
  const odczyty = path.join(katalog, 'odczyty');
  fs.mkdirSync(odczyty);
  const zapisyVarmero = [];
  const wywolaniaClaude = [];
  const google = atrapaGoogle({ katalogArkuszy, katalogDysku: path.join(katalog, 'dysk') });
  google.dodajFolder(FOLDER, 'Protokoły testowe');
  const zewnetrzne = [];
  const env = {
    DB: utworzD1(),
    KLUCZ_GLOWNY: crypto.randomBytes(32).toString('base64'),
    WLASCICIEL: 'admin@firma.test',
    DOMENY_FIRMOWE: 'firma.test',
    GOOGLE_CLIENT_ID: CLIENT_ID,
    LIMIT_ZAPYTAN: opcje.limitZapytan || '900',
    ATRAPA_FETCH: async (url, init) => {
      zewnetrzne.push(String(url).split('?')[0]);
      return polacz([
        atrapaTokeninfo(CLIENT_ID, opcje.tokeninfo || {}),
        varmero,
        atrapaClaude(odczyty, wywolaniaClaude),
        google
      ])(url, init);
    }
  };
  const varmero = atrapaVarmero({ zlecenia: opcje.zlecenia || ZLECENIA, urzadzenia: URZADZENIA, rejestracje: REJESTRACJE, dziennikZapisow: zapisyVarmero });
  const wywolaj = async (z, naglowki = {}) => {
    const r = await worker.fetch(new Request('http://test.local/api', { method: 'POST', body: JSON.stringify(z), headers: naglowki }), env, { waitUntil() {} });
    return r.json();
  };
  const dodajOdczyt = (bufor, odczyt) => fs.writeFileSync(path.join(odczyty, crypto.createHash('sha256').update(bufor).digest('hex') + '.json'), JSON.stringify(odczyt));
  const arkusz = () => JSON.parse(fs.readFileSync(path.join(katalogArkuszy, ARKUSZ + '.json'), 'utf8'));
  const zmienArkusz = (fn) => { const a = arkusz(); fn(a); fs.writeFileSync(path.join(katalogArkuszy, ARKUSZ + '.json'), JSON.stringify(a)); };
  const s = { katalog, env, worker, wywolaj, zapisyVarmero, wywolaniaClaude, zewnetrzne, dodajOdczyt, arkusz, zmienArkusz, google };
  if (opcje.bezUstawien) return s;
  // ustawienia startowe – przez API, jak administrator
  const admin = await zaloguj(s, 'admin@firma.test');
  const u = await admin('ustawienia.zapisz', Object.assign({
    VARMERO_EMAIL: 'konto@firma.test', VARMERO_PASSWORD: 'atrapa', ANTHROPIC_API_KEY: 'atrapa',
    OEM_EMAIL: 'weryfikator@oem.test', OEM_OSOBA: 'Weryfikator OEM', FOLDER_ID: FOLDER
  }, opcje.ustawienia || {}));
  if (!u.ok) throw new Error(u.blad);
  return { ...s, admin };
}

/** Logowanie testowe; zwraca funkcję wywołującą akcje z sesją (i tokenem Google, jak przeglądarka). */
export async function zaloguj(s, email, { google = true } = {}) {
  const r = await s.wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:' + email } });
  if (!r.ok) throw new Error(r.blad);
  return (akcja, dane) => s.wywolaj({ akcja, sesja: r.wynik.sesja, dane, google: google ? 'dev:' + email : undefined });
}

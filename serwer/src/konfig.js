/**
 * Protokoły Varmero – serwer (Cloudflare Workers + baza D1).
 *
 * Sekrety (hasło Varmero, klucz Claude) są w bazie D1 ZASZYFROWANE kluczem z sekretu Workera
 * KLUCZ_GLOWNY – nigdy w kodzie ani w repozytorium. Arkusze i Dysk Google obsługiwane są
 * tokenem zalogowanego pracownika (jego uprawnienia), a nie kontem serwisowym.
 */

export const KONFIG = {
  WERSJA: '2.0.0',
  STREFA: 'Europe/Warsaw',

  VARMERO_KLIENT: 'https://moje.varmero.pl/api-client/api/',
  VARMERO_URZADZENIA: 'https://moje.varmero.pl/api-device/api/',
  VARMERO_PORTAL: 'https://serwis.varmero.pl/',
  VARMERO_STRONA: 25,                 // portal przyjmuje PageLength 5–25
  VARMERO_PORCJA: 5 * 1024 * 1024,    // rozmiar porcji przy wysyłaniu pliku (jak w portalu)

  ANTHROPIC_URL: 'https://api.anthropic.com/v1/messages',
  ANTHROPIC_WERSJA: '2026-10-21',
  MODEL_SZYBKI: 'claude-haiku-5-5',   // decyzja użytkownika: tanio i szybko
  MODEL_DOKLADNY: 'claude-opus-5-5',  // „Przeczytaj dokładniej”

  // Identyfikator klienta OAuth (wartość jawna z założenia – jest też w public/config.js).
  // Projekt Google Cloud 460087887322 (ten sam klient co aplikacja audytowa).
  GOOGLE_CLIENT_ID: '460087887322-dcbpakdmkhor2ahf8tlap11ban8ic6gj.apps.googleusercontent.com',

  SESJA_GODZIN: 12,
  INTERNET_DNI: 3,                    // brak danych z pompy dłużej niż tyle dni = brak Internetu
  DOMYSLNA_NOTATKA: 'brak uwag',
  URZADZEN_NA_SYNCHRONIZACJE: 150,    // ile urządzeń sprawdzać w jednym przebiegu (rotacyjnie)
  // Odbiorca zestawień w OEM Energy – ustawiany przez administratora (OEM_EMAIL / OEM_OSOBA),
  // celowo nie w kodzie (repozytorium jest publiczne).
  OEM_EMAIL: '',
  OEM_OSOBA: ''
};

/** Statusy zleceń w portalu (klucze z api-client Dictionary/GetAll, nazwy z Translate). */
export const STATUSY_VARMERO = {
  ts_new: 'Nowe',
  ts_assigned: 'Przypisano',
  ts_accepted: 'Przyjęte',
  ts_inprogress: 'W trakcie',
  ts_completed: 'Zakończone',
  ts_closed: 'Zamknięte',
  ts_tobesettled: 'Do rozliczenia',
  ts_objections: 'Zastrzeżenia',
  ts_rejected: 'Odrzucono'
};

/** Zlecenie w tym statusie czeka na protokół i można je zakończyć przez aplikację. */
export const STATUSY_DO_OBSLUGI = ['ts_new', 'ts_assigned', 'ts_accepted', 'ts_inprogress'];

/** Etapy rozliczenia jednego uruchomienia – kolejność ma znaczenie (pulpit, filtry). */
export const ETAPY = [
  { klucz: 'oczekuje_na_protokol', nazwa: 'Oczekuje na protokół' },
  { klucz: 'otrzymany', nazwa: 'Protokół otrzymany' },
  { klucz: 'do_poprawy', nazwa: 'Wymaga poprawy' },
  { klucz: 'oczekuje_oem', nazwa: 'W Varmero – czeka na weryfikację OEM' },
  { klucz: 'do_wyjasnienia', nazwa: 'Uwagi OEM do wyjaśnienia' },
  { klucz: 'zweryfikowany', nazwa: 'Zweryfikowany przez OEM' },
  { klucz: 'zestawienie_oem', nazwa: 'Zestawienie przekazane do OEM' },
  { klucz: 'zgoda_fv', nazwa: 'Zgoda OEM na fakturę' },
  { klucz: 'zafakturowane', nazwa: 'Zafakturowane' }
];

/** Pola wpisu rejestru uruchomień. */
export const KOLUMNY_URUCHOMIEN = [
  'id', 'taskId', 'nrZlecenia', 'deviceId', 'inwestycjaId', 'gmina',
  'miejscowosc', 'ulica', 'nrDomu', 'kodPocztowy', 'adres', 'klient', 'model',
  'snWewn', 'snZewn', 'instalatorId', 'instalator', 'wykonawca',
  'dataOtrzymania', 'dataUruchomienia', 'kompletnosc', 'problemy', 'internet', 'ostatniKontakt', 'urzadzenieSprawdzono',
  'statusVarmero', 'statusZmiana', 'komentarzOem', 'kodOem', 'dataZamkniecia', 'plikiVarmero',
  'zrodlo', 'plikId', 'plikNazwa', 'plikHash', 'wyslanoDoVarmero', 'wyslal',
  'arkuszStatus', 'arkuszKomorka', 'arkuszAdres', 'arkuszKlient', 'arkuszGmina',
  'zestawienieData', 'zgodaFv', 'zgodaFvData', 'nrFaktury', 'uwagi',
  'utworzono', 'zmieniono', 'zmienil', 'wersja'
];

export const KOLUMNY_INWESTYCJI = [
  'id', 'nazwa', 'gminy', 'arkuszId', 'arkuszUrl', 'arkuszNazwa', 'karta', 'wierszNaglowka',
  'pierwszyWiersz', 'kolKlient', 'kolAdres', 'kolGmina', 'kolProtokol', 'folderId',
  'aktywna', 'uwagi', 'utworzono', 'zmieniono', 'zmienil', 'wersja'
];

export const KOLUMNY_INSTALATOROW = [
  'id', 'imie', 'nazwisko', 'firma', 'podwykonawca', 'telefon', 'aliasy', 'aktywny',
  'utworzono', 'zmieniono', 'zmienil', 'wersja'
];

export const KOLUMNY_UZYTKOWNIKOW = ['email', 'rola', 'aktywny', 'imie', 'dodano', 'dodal'];

/**
 * Kontrola protokołu i dopasowanie do zlecenia Varmero.
 * Czyste funkcje (bez sieci i bazy) – testowane w test/*.test.js.
 *
 * Poziomy problemów:
 *  - 'blad'        – OEM odrzuci albo dane się nie zgadzają; blokuje wysyłkę do Varmero,
 *                    chyba że pracownik świadomie potwierdzi, że sprawdził dokument
 *  - 'sprawdz'     – odczyt niepewny: trzeba spojrzeć na wskazaną stronę
 *  - 'ostrzezenie' – coś nietypowego, ale nie musi być błędem
 */
import { STATUSY_DO_OBSLUGI, STATUSY_VARMERO } from './konfig.js';
import { PYTANIA_KONTROLNE, RODZAJE_STRON } from './odczyt.js';
import {
  dataZTekstu, levenshtein, zgodnoscAdresow, gminaPasuje, zgodnoscOsob, dataPL, tokeny,
  rdzenNazwiska, podobneSlowo, normalizuj, listaZTekstu
} from './narzedzia.js';

export function problem_(lista, poziom, tekst, strona, pole) {
  lista.push({ poziom: poziom, tekst: tekst, strona: strona || null, pole: pole || null });
}

function wartoscPola_(p) {
  return p && p.wartosc != null ? String(p.wartosc).trim() : '';
}

function sprawdzPole_(lista, p, nazwa, wymagane, pole) {
  if (!p || p.pewnosc === 'puste' || !wartoscPola_(p) && p.pewnosc !== 'nieczytelne') {
    if (wymagane) problem_(lista, 'blad', 'Brak: ' + nazwa + '.', p && p.strona, pole);
    return;
  }
  if (p.pewnosc === 'nieczytelne') problem_(lista, wymagane ? 'blad' : 'sprawdz', nazwa + ' – wpis nieczytelny.', p.strona, pole);
  else if (p.pewnosc === 'niepewne') problem_(lista, 'sprawdz', nazwa + ' – odczyt niepewny („' + wartoscPola_(p) + '”), sprawdź na skanie.', p.strona, pole);
}

function zaznaczone_(grupa) {
  return Object.keys(grupa || {}).filter(function (k) { return grupa[k] && grupa[k].stan === 'zaznaczone'; });
}

function niejasne_(grupa) {
  return Object.keys(grupa || {}).filter(function (k) { return grupa[k] && grupa[k].stan === 'niejasne'; });
}

function stronaGrupy_(grupa) {
  var k = Object.keys(grupa || {}).filter(function (x) { return grupa[x] && grupa[x].strona; })[0];
  return k ? grupa[k].strona : null;
}

export function normalizujModel(s) {
  var m = /(\d{4})/.exec(String(s || ''));
  return m ? 'VPM' + m[1] : '';
}

/** Wartości rozpoznane z odczytu (do formularza „sprawdź dane”). */
export function daneZOdczytu(o) {
  if (!o) return {};
  var modele = zaznaczone_(o.jednostka_zewnetrzna);
  var boxy = zaznaczone_(o.jednostka_wewnetrzna);
  var dataTekst = wartoscPola_(o.data_przekazania);
  var dataUr = dataZTekstu(dataTekst);
  if (!dataUr) {
    var m = /(\d{1,2}[.\-\/]\d{1,2}[.\-\/]\d{2,4})/.exec(wartoscPola_(o.ankieta_data_miejsce));
    if (m) dataUr = dataZTekstu(m[1]);
  }
  return {
    klient: wartoscPola_(o.klient),
    telefon: wartoscPola_(o.telefon),
    email: wartoscPola_(o.email),
    kodPocztowy: wartoscPola_(o.kod_pocztowy).replace(/\s+/g, ''),
    miejscowosc: wartoscPola_(o.miejscowosc),
    ulicaNr: wartoscPola_(o.ulica_nr),
    model: modele.length === 1 ? modele[0] : '',
    box: boxy.length === 1 ? boxy[0] : '',
    snWewn: wartoscPola_(o.numer_seryjny_wewnetrzny).replace(/\s+/g, ''),
    snZewn: (o.numery_seryjne_zewnetrzne || []).map(wartoscPola_).map(function (s) { return s.replace(/\s+/g, ''); }).filter(Boolean),
    dataUruchomienia: dataUr,
    dataUruchomieniaTekst: dataTekst,
    uwagi: wartoscPola_(o.uwagi),
    uwagiBrakInternetu: !!o.uwagi_brak_internetu,
    podpisSerwisu: wartoscPola_(o.podpis_serwisu_tekst),
    zgodaZdalnyDostep: o.zgody && o.zgody.zdalny_dostep ? o.zgody.zdalny_dostep.odpowiedz : 'brak',
    zgodaMonitorowanie: o.zgody && o.zgody.monitorowanie ? o.zgody.monitorowanie.odpowiedz : 'brak'
  };
}

/** Kontrola kompletności samego dokumentu (na podstawie odczytu skanu). */
export function kontrolaDokumentu(o) {
  var p = [];
  if (!o) return p;
  var strony = o.strony || [];
  var rodzaje = strony.map(function (s) { return s.rodzaj; });
  [['dane', 'strona 1 (dane klienta i urządzeń)'], ['konfiguracja', 'strona 2 (konfiguracja instalacji)'],
   ['lista_montaz', 'strona z listą kontrolną montażu'], ['lista_elektryka', 'strona z podłączeniami elektrycznymi, uwagami i podpisami']]
    .forEach(function (w) { if (rodzaje.indexOf(w[0]) < 0) problem_(p, 'blad', 'Brak strony: ' + w[1] + '.'); });
  var nowyWzor = strony.some(function (s) { return /12\s*\/\s*2025/.test(s.kod_wzoru || ''); });
  if (rodzaje.indexOf('zgody') < 0) {
    problem_(p, nowyWzor ? 'blad' : 'ostrzezenie', 'Brak strony z ankietą zgód dla producenta' + (nowyWzor ? ' (jest w tym wzorze protokołu).' : '.'));
  }
  rodzaje.forEach(function (r, i) {
    if (rodzaje.indexOf(r) !== i && r !== 'inna' && r !== 'pusta') problem_(p, 'ostrzezenie', 'Strona „' + RODZAJE_STRON[r] + '” występuje więcej niż raz.', strony[i].numer);
  });
  strony.forEach(function (s) {
    if (s.czytelnosc === 'nieczytelna') problem_(p, 'blad', 'Strona ' + s.numer + ' jest nieczytelna – potrzebny lepszy skan.', s.numer);
    else if (s.czytelnosc === 'slaba') problem_(p, 'sprawdz', 'Strona ' + s.numer + ' jest słabo czytelna.', s.numer);
    if (s.rodzaj === 'inna') problem_(p, 'ostrzezenie', 'Strona ' + s.numer + ' nie wygląda na stronę protokołu uruchomienia.', s.numer);
  });

  sprawdzPole_(p, o.klient, 'imię i nazwisko użytkownika instalacji', true, 'klient');
  if (!wartoscPola_(o.telefon) && !wartoscPola_(o.email)) problem_(p, 'ostrzezenie', 'Brak danych kontaktowych (telefon i e-mail puste).', o.telefon && o.telefon.strona);
  else { sprawdzPole_(p, o.telefon, 'telefon kontaktowy', false, 'telefon'); sprawdzPole_(p, o.email, 'e-mail kontaktowy', false, 'email'); }
  sprawdzPole_(p, o.kod_pocztowy, 'kod pocztowy', true, 'kodPocztowy');
  sprawdzPole_(p, o.miejscowosc, 'miejscowość', true, 'miejscowosc');
  sprawdzPole_(p, o.ulica_nr, 'ulica / nr posesji', true, 'ulicaNr');

  var modele = zaznaczone_(o.jednostka_zewnetrzna);
  if (niejasne_(o.jednostka_zewnetrzna).length) problem_(p, 'sprawdz', 'Typ jednostki zewnętrznej – zaznaczenie niejasne.', stronaGrupy_(o.jednostka_zewnetrzna), 'model');
  else if (modele.length === 0) problem_(p, 'blad', 'Nie zaznaczono typu jednostki zewnętrznej (VPM 9008 / 9012 / 9020).', stronaGrupy_(o.jednostka_zewnetrzna), 'model');
  else if (modele.length > 1) problem_(p, 'blad', 'Zaznaczono kilka typów jednostki zewnętrznej: ' + modele.join(', ') + '.', stronaGrupy_(o.jednostka_zewnetrzna), 'model');

  var sn = (o.numery_seryjne_zewnetrzne || []).filter(function (x) { return wartoscPola_(x) || x.pewnosc === 'nieczytelne'; });
  if (!sn.length) problem_(p, 'blad', 'Brak numeru seryjnego jednostki zewnętrznej.', null, 'snZewn');
  sn.forEach(function (x) { sprawdzPole_(p, x, 'numer seryjny jednostki zewnętrznej', true, 'snZewn'); });

  var boxy = zaznaczone_(o.jednostka_wewnetrzna);
  if (niejasne_(o.jednostka_wewnetrzna).length) problem_(p, 'sprawdz', 'Typ jednostki wewnętrznej – zaznaczenie niejasne.', stronaGrupy_(o.jednostka_wewnetrzna));
  else if (boxy.length !== 1) problem_(p, 'blad', boxy.length ? 'Zaznaczono kilka typów jednostki wewnętrznej.' : 'Nie zaznaczono typu jednostki wewnętrznej (eBOX / kBOX / hBOX).', stronaGrupy_(o.jednostka_wewnetrzna));
  sprawdzPole_(p, o.numer_seryjny_wewnetrzny, 'numer seryjny jednostki wewnętrznej', true, 'snWewn');

  var czynnik = zaznaczone_(o.czynnik);
  if (!czynnik.length) problem_(p, 'blad', 'Nie zaznaczono czynnika grzewczego (woda / glikol).', stronaGrupy_(o.czynnik));
  if (czynnik.indexOf('glikol') >= 0 && !wartoscPola_(o.punkt_zamarzania)) problem_(p, 'ostrzezenie', 'Zaznaczono glikol, ale nie wpisano punktu zamarzania.', o.punkt_zamarzania && o.punkt_zamarzania.strona);
  if (!zaznaczone_(o.tryby).length) problem_(p, 'blad', 'Nie zaznaczono trybu pracy instalacji (CO / CWU / chłodzenie).', stronaGrupy_(o.tryby));
  if (rodzaje.indexOf('konfiguracja') >= 0 && !(o.konfiguracja_liczba_zaznaczen > 0)) {
    problem_(p, 'ostrzezenie', 'Strona „Aktualna konfiguracja instalacji” nie ma żadnego zaznaczenia.', (strony.filter(function (s) { return s.rodzaj === 'konfiguracja'; })[0] || {}).numer);
  }

  var odpowiedzi = {};
  (o.lista_kontrolna || []).forEach(function (x) { odpowiedzi[x.id] = x; });
  PYTANIA_KONTROLNE.forEach(function (q) {
    var a = odpowiedzi[q.id] || { odpowiedz: 'brak', strona: null };
    if (a.odpowiedz === 'brak' && !q.warunkowe) problem_(p, 'blad', 'Lista kontrolna – brak odpowiedzi: „' + q.tekst + '”.', a.strona);
    else if (a.odpowiedz === 'obie') problem_(p, 'blad', 'Lista kontrolna – zaznaczone i „Tak”, i „Nie”: „' + q.tekst + '”.', a.strona);
    else if (a.odpowiedz === 'niejasne') problem_(p, 'sprawdz', 'Lista kontrolna – niejasne zaznaczenie: „' + q.tekst + '”.', a.strona);
    else if (a.odpowiedz === 'nie' && !q.warunkowe) problem_(p, 'ostrzezenie', 'Lista kontrolna – odpowiedź „Nie”: „' + q.tekst + '”. Sprawdź, czy OEM to zaakceptuje.', a.strona);
  });

  var dataTekst = wartoscPola_(o.data_przekazania);
  if (!dataTekst && o.data_przekazania && o.data_przekazania.pewnosc !== 'nieczytelne') {
    problem_(p, 'blad', 'Brak daty przekazania pompy do eksploatacji („Z dniem …”). OEM odrzuca protokoły bez daty uruchomienia.', o.data_przekazania.strona, 'dataUruchomienia');
  } else if (!dataZTekstu(dataTekst)) {
    problem_(p, 'sprawdz', 'Data przekazania do eksploatacji jest nieczytelna („' + dataTekst + '”) – wpisz ją ręcznie.', o.data_przekazania && o.data_przekazania.strona, 'dataUruchomienia');
  } else if (o.data_przekazania.pewnosc === 'niepewne') {
    problem_(p, 'sprawdz', 'Data przekazania do eksploatacji – odczyt niepewny („' + dataTekst + '”).', o.data_przekazania.strona, 'dataUruchomienia');
  }
  var tn = o.przekazanie_tak_nie || {};
  if (tn.odpowiedz === 'nie') problem_(p, 'blad', 'Przy „Przekazanie urządzenia do eksploatacji” zaznaczono „Nie”.', tn.strona);
  else if (tn.odpowiedz === 'brak') problem_(p, 'ostrzezenie', 'Przy „Przekazanie urządzenia do eksploatacji” nie zaznaczono „Tak”.', tn.strona);
  else if (tn.odpowiedz === 'obie' || tn.odpowiedz === 'niejasne') problem_(p, 'sprawdz', 'Przekazanie do eksploatacji – niejasne zaznaczenie Tak/Nie.', tn.strona);

  [[o.podpis_uzytkownika, 'podpisu użytkownika instalacji'], [o.podpis_serwisu, 'podpisu firmy serwisowej (instalatora)']].forEach(function (w) {
    var pd = w[0] || { stan: 'brak' };
    if (pd.stan === 'brak') problem_(p, 'blad', 'Brak ' + w[1] + '.', pd.strona);
    else if (pd.stan === 'niejasne') problem_(p, 'sprawdz', 'Nie wiadomo, czy jest ' + w[1].replace(/^podpisu/, 'podpis') + ' – sprawdź.', pd.strona);
  });

  if (rodzaje.indexOf('zgody') >= 0) {
    var z = o.zgody || {};
    ['zdalny_dostep', 'monitorowanie'].forEach(function (k) {
      var a = z[k] || { odpowiedz: 'brak' };
      var nazwa = k === 'zdalny_dostep' ? 'zdalny dostęp przez Internet' : 'zdalne monitorowanie';
      if (a.odpowiedz === 'brak') problem_(p, 'ostrzezenie', 'Ankieta zgód – brak odpowiedzi: ' + nazwa + '.', a.strona);
      else if (a.odpowiedz === 'obie' || a.odpowiedz === 'niejasne') problem_(p, 'sprawdz', 'Ankieta zgód – niejasna odpowiedź: ' + nazwa + '.', a.strona);
    });
    var pa = o.podpis_ankiety || { stan: 'brak' };
    if (pa.stan === 'brak') problem_(p, 'blad', 'Ankieta zgód nie jest podpisana przez użytkownika.', pa.strona);
  }
  if (o.inne_uwagi_czytajacego) problem_(p, 'ostrzezenie', 'Uwaga do skanu: ' + o.inne_uwagi_czytajacego);
  return p;
}

/**
 * Ocena kandydata (zlecenia Varmero) względem protokołu. kandydat = skrótZlecenia + urzadzenie + rejestracja.
 * Zwraca { wynik 0..1, zgodnosc: {...}, mozna: bool, powodBlokady }.
 */
export function ocenKandydata(k, dane, plik, powody) {
  var w = 0, zg = {};
  var snW = (dane.snWewn || '').toUpperCase(), snZ = (dane.snZewn || []).map(function (s) { return s.toUpperCase(); });
  zg.snWewn = snW ? (snW === String(k.snWewn).toUpperCase() ? 'tak' : (levenshtein(snW, String(k.snWewn).toUpperCase()) <= 1 ? 'prawie' : 'nie')) : 'brak';
  zg.snZewn = snZ.length ? (snZ.indexOf(String(k.snZewn).toUpperCase()) >= 0 ? 'tak' : (snZ.some(function (s) { return levenshtein(s, String(k.snZewn).toUpperCase()) <= 1; }) ? 'prawie' : 'nie')) : 'brak';
  if (zg.snWewn === 'tak') w += 0.5; else if (zg.snWewn === 'prawie') w += 0.35;
  if (zg.snZewn === 'tak') w += 0.25; else if (zg.snZewn === 'prawie') w += 0.15;

  var adresyProtokolu = [plik && plik.adres, [dane.miejscowosc, dane.ulicaNr].filter(Boolean).join(' ')].filter(Boolean);
  var adresV = [k.gmina, k.ulica, k.nrDomu].join(' ');
  var najA = 0;
  adresyProtokolu.forEach(function (a) { najA = Math.max(najA, zgodnoscAdresow(adresV, a), zgodnoscAdresow(k.ulica + ' ' + k.nrDomu, a)); });
  zg.adres = adresyProtokolu.length ? (najA >= 0.99 ? 'tak' : najA >= 0.5 ? 'czesciowo' : 'nie') : 'brak';
  w += 0.2 * najA;
  if (plik && plik.gmina) { zg.gmina = gminaPasuje(k.gmina, [plik.gmina]) ? 'tak' : 'nie'; if (zg.gmina === 'tak') w += 0.05; }
  if (dane.kodPocztowy && k.kodPocztowy) zg.kod = dane.kodPocztowy === k.kodPocztowy ? 'tak' : 'nie';
  if (dane.klient && k.klient) { var o = zgodnoscOsob(dane.klient, k.klient); zg.klient = o >= 0.99 ? 'tak' : o >= 0.5 ? 'czesciowo' : 'nie'; w += 0.1 * o; }
  if (dane.model && k.model) zg.model = normalizujModel(dane.model) === normalizujModel(k.model) ? 'tak' : 'nie';

  var mozna = true, powod = '';
  if (k.typ !== 'tt_start') { mozna = false; powod = 'To nie jest zlecenie pierwszego uruchomienia (' + (k.typ === 'tt_service' ? 'naprawa' : k.typ) + ').'; }
  else if (k.status === 'ts_completed') { mozna = false; powod = 'Protokół został już dodany – zlecenie ma status „Zakończone” i czeka na weryfikację OEM.'; }
  else if (k.status === 'ts_closed') { mozna = false; powod = 'Zlecenie jest zamknięte (zweryfikowane przez OEM) – nie dodajemy protokołu drugi raz.'; }
  else if (STATUSY_DO_OBSLUGI.indexOf(k.status) < 0) { mozna = false; powod = 'Zlecenie ma status „' + (STATUSY_VARMERO[k.status] || k.status) + '” – wymaga wyjaśnienia z OEM, a nie ponownego dodania.'; }
  return { wynik: Math.round(Math.min(1, w) * 100) / 100, zgodnosc: zg, mozna: mozna, powodBlokady: powod, powody: powody || [] };
}

/** Wybór zlecenia: tylko gdy jest jeden pewny kandydat. Przy niejednoznaczności – decyduje człowiek. */
export function wybierzKandydata(kandydaci) {
  var start = kandydaci.filter(function (k) { return k.typ === 'tt_start'; }).sort(function (a, b) { return b.ocena.wynik - a.ocena.wynik; });
  if (!start.length) return { taskId: null, powod: 'Nie znaleziono zlecenia pierwszego uruchomienia dla tego protokołu.' };
  var a = start[0], b = start[1];
  var pewnaTozsamosc = a.ocena.zgodnosc.snWewn === 'tak' || a.ocena.zgodnosc.snZewn === 'tak' || a.ocena.zgodnosc.adres === 'tak';
  if (a.ocena.wynik < 0.45 || !pewnaTozsamosc) return { taskId: null, powod: 'Dopasowanie jest niepewne – wybierz zlecenie ręcznie.' };
  if (b && b.ocena.wynik > a.ocena.wynik - 0.25) return { taskId: null, powod: 'Kilka zleceń pasuje podobnie – wybierz właściwe ręcznie.' };
  if (a.ocena.zgodnosc.snWewn === 'nie' && a.ocena.zgodnosc.snZewn === 'nie') return { taskId: null, powod: 'Adres pasuje, ale numery seryjne z protokołu są inne niż w zleceniu – sprawdź.' };
  return { taskId: a.taskId, powod: '' };
}

/** Problemy wynikające z porównania protokołu z wybranym zleceniem i urządzeniem w Varmero. */
export function kontrolaZgodnosciZVarmero(k, dane, odczytJest) {
  var p = [];
  if (!k) return p;
  var z = k.ocena.zgodnosc;
  if (odczytJest) {
    if (z.snWewn === 'nie') problem_(p, 'blad', 'Numer seryjny jednostki wewnętrznej z protokołu (' + dane.snWewn + ') jest inny niż w zleceniu (' + k.snWewn + ').', null, 'snWewn');
    if (z.snWewn === 'prawie') problem_(p, 'sprawdz', 'Numer seryjny jednostki wewnętrznej różni się jednym znakiem od zlecenia (' + dane.snWewn + ' / ' + k.snWewn + ') – prawdopodobnie błąd odczytu.', null, 'snWewn');
    if (z.snZewn === 'nie' && k.snZewn) problem_(p, 'blad', 'Numer seryjny jednostki zewnętrznej z protokołu jest inny niż w zleceniu (' + k.snZewn + ').', null, 'snZewn');
    if (z.snZewn === 'prawie') problem_(p, 'sprawdz', 'Numer seryjny jednostki zewnętrznej różni się jednym znakiem od zlecenia (' + k.snZewn + ').', null, 'snZewn');
    if (z.klient === 'nie') problem_(p, 'ostrzezenie', 'Nazwisko z protokołu („' + dane.klient + '”) nie pasuje do rejestracji w Varmero („' + k.klient + '”).', null, 'klient');
    if (z.model === 'nie') problem_(p, 'ostrzezenie', 'Model z protokołu (' + dane.model + ') jest inny niż urządzenie w Varmero (' + k.model + ').', null, 'model');
    if (z.kod === 'nie') problem_(p, 'ostrzezenie', 'Kod pocztowy z protokołu (' + dane.kodPocztowy + ') jest inny niż w zleceniu (' + k.kodPocztowy + ').', null, 'kodPocztowy');
  }
  if (z.adres === 'nie') problem_(p, 'blad', 'Adres z protokołu / nazwy pliku nie pasuje do adresu zlecenia (' + k.adres + ').');
  if (!k.ocena.mozna) problem_(p, 'blad', k.ocena.powodBlokady);
  else if (k.pliki && k.pliki.length) problem_(p, 'ostrzezenie', 'W zleceniu są już pliki (' + k.pliki.map(function (f) { return f.nazwa; }).join(', ') + '). Upewnij się, że nie dodajesz tego samego protokołu drugi raz.');
  if (k.internet === 'nie') {
    if (odczytJest && dane.uwagiBrakInternetu) {
      problem_(p, 'ostrzezenie', 'Pompa nie wysyła danych do Varmero (brak Internetu) – w uwagach na protokole jest o tym informacja, więc OEM powinien przyjąć.');
    } else {
      problem_(p, 'blad', 'Pompa nie wysyła danych do Varmero (brak połączenia z Internetem' + (k.ostatniKontakt ? ' od ' + dataPL(k.ostatniKontakt) : '') + '), a w „Dodatkowych uwagach” na protokole ' + (odczytJest ? 'nie ma' : 'musi być') + ' o tym informacji. Bez tej uwagi OEM odrzuci protokół – instalator musi ją dopisać.', null, 'uwagi');
    }
  }
  if (odczytJest && (dane.zgodaZdalnyDostep === 'nie' || dane.zgodaMonitorowanie === 'nie')) {
    problem_(p, 'ostrzezenie', 'Klient nie wyraził zgody na ' + (dane.zgodaZdalnyDostep === 'nie' ? 'zdalny dostęp' : 'zdalne monitorowanie') + ' – OEM może o to dopytać.');
  }
  return p;
}

/** Propozycja instalatora na podstawie czytelnego podpisu firmy serwisowej. */
export function zaproponujInstalatora(podpis, instalatorzy) {
  if (!podpis) return null;
  var slowa = tokeny(podpis);
  var najlepszy = null, najW = 0;
  instalatorzy.filter(function (i) { return i.aktywny !== 'nie'; }).forEach(function (i) {
    var kandydaci = [i.nazwisko].concat(listaZTekstu(i.aliasy));
    var w = 0;
    kandydaci.forEach(function (n) {
      var r = rdzenNazwiska(n);
      if (r && slowa.some(function (s) { return podobneSlowo(rdzenNazwiska(s), r); })) w = Math.max(w, 1);
    });
    if (w && i.imie && slowa.some(function (s) { return podobneSlowo(s, normalizuj(i.imie)) || podobneSlowo(s.replace(/^g(r)?e/, 'gr'), normalizuj(i.imie)); })) w += 0.2;
    if (w > najW) { najW = w; najlepszy = i; }
  });
  return najlepszy ? najlepszy.id : null;
}

/** Etap rozliczenia wpisu rejestru (wyliczany, nie zapisywany). */
export function etapWpisu(r) {
  if (r.nrFaktury) return 'zafakturowane';
  if (r.zgodaFv === 'tak') return 'zgoda_fv';
  if (r.zestawienieData) return 'zestawienie_oem';
  var s = r.statusVarmero;
  if (s === 'ts_closed') return 'zweryfikowany';
  if (s === 'ts_objections' || s === 'ts_rejected' || s === 'ts_tobesettled') return 'do_wyjasnienia';
  if (s === 'ts_inprogress' && r.komentarzOem) return 'do_poprawy';  // OEM cofnął zlecenie z uwagą
  if (r.kompletnosc === 'braki') return 'do_poprawy';
  if (s === 'ts_completed') return 'oczekuje_oem';
  if (r.dataOtrzymania || r.plikId) return 'otrzymany';
  return 'oczekuje_na_protokol';
}

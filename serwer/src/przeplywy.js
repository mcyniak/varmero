/**
 * Główne przepływy pracy:
 *  1. analizujProtokol   – odczyt skanu, szukanie zlecenia w Varmero, kontrola (nic nie zapisuje),
 *  2. zarejestrujOdbior  – PDF na Dysk, wpis w rejestrze, „Nazwisko – data” w tabeli inwestycji,
 *  3. wyslijDoVarmero    – po świadomej decyzji: plik + notatki + „Uruchomiono poprawnie” w portalu.
 * Odbiór protokołu (2) jest niezależny od wysyłki do Varmero (3) i od akceptacji OEM.
 */
import { KONFIG, KOLUMNY_URUCHOMIEN, STATUSY_DO_OBSLUGI, STATUSY_VARMERO } from './konfig.js';
import { pozostaloZapytan } from './kontekst.js';
import {
  BladAplikacji, analizujNazwePliku, bezpiecznyJSON, dataPL, dzisISO, gminaPasuje, listaZTekstu,
  literaKolumny, numerKolumny, sha256Hex, terazISO, tenSamAdres
} from './narzedzia.js';
import {
  wczytajTabele, znajdzRekord, zapiszRekord, zapiszRekordyHurtem, zBlokada, zapiszHistorie, ustawienie,
  pamiecPobierz, pamiecZapisz, zajmij, zwolnij, czyUstawione, wyczyscPamiecTabel
} from './baza.js';
import {
  szukajZlecenVarmero, zlecenieWgNumeru, urzadzenieVarmero, rejestracjaVarmero, ocenInternet, skrotZlecenia,
  wyslijPlikDoZleceniaVarmero, zakonczUruchomienieVarmero, ustawZgodyVarmero, pobierzPlikVarmero
} from './varmero.js';
import { odczytajProtokolClaude } from './odczyt.js';
import {
  problem_, daneZOdczytu, kontrolaDokumentu, ocenKandydata, wybierzKandydata, kontrolaZgodnosciZVarmero,
  zaproponujInstalatora, etapWpisu, normalizujModel
} from './protokol.js';
import { wierszeInwestycji, dopasujWiersz, tekstOdbioru, zapiszOdbiorWArkuszu } from './arkusze.js';
import { podfolder, podfoldery, plikIstnieje, utworzPlik, pobierzPlik } from './google.js';
import { inwestycjaDlaGminy, polaZeZlecenia } from './synchronizacja.js';

const MAKS_PDF = 20 * 1024 * 1024;

function bajtyPdf(pdfBase64) {
  if (!pdfBase64 || typeof pdfBase64 !== 'string') throw new BladAplikacji('Brak pliku PDF.', 'zle_dane');
  const bajty = new Uint8Array(Buffer.from(pdfBase64, 'base64'));
  if (bajty.length > MAKS_PDF) throw new BladAplikacji('Plik jest za duży (ponad 20 MB). Zeskanuj protokół w niższej rozdzielczości.', 'zle_dane');
  if (!(bajty[0] === 0x25 && bajty[1] === 0x50 && bajty[2] === 0x44 && bajty[3] === 0x46)) throw new BladAplikacji('To nie jest plik PDF.', 'zle_dane');
  return bajty;
}

const instalator = (id) => (id ? znajdzRekord('instalatorzy', id) : null);
const inwestycja = (id) => (id ? znajdzRekord('inwestycje', id) : null);

/** Kandydat do pokazania: zlecenie + urządzenie + rejestracja + ocena + własne problemy. */
async function przygotujKandydata(znaleziony, dane, plik, odczytJest, rejestr) {
  const k = skrotZlecenia(znaleziony.zlecenie);
  if (pozostaloZapytan() >= 3) {
    const [u, reg] = await Promise.all([
      urzadzenieVarmero(k.deviceId).catch((e) => ({ blad: e.message })),
      rejestracjaVarmero(k.deviceId).catch(() => null)
    ]);
    if (u.blad) { k.bladUrzadzenia = u.blad; k.internet = 'nieznany'; }
    else {
      k.model = normalizujModel(u.name) || u.name || '';
      k.ostatniKontakt = u.ostatniKontakt;
      k.internet = ocenInternet(u.ostatniKontakt);
      k.zgody = { monitorowanie: !!u.monitoringConsent, zdalnyDostep: !!u.remoteAccessConsent };
    }
    k.klient = reg ? reg.klient : '';
  } else {
    k.bladUrzadzenia = 'Nie sprawdzono urządzenia (limit zapytań serwera) – odśwież analizę.';
    k.internet = 'nieznany';
    k.klient = '';
  }
  k.ocena = ocenKandydata(k, dane, plik, znaleziony.powody);
  const wpis = rejestr.find((r) => r.taskId === k.taskId);
  k.wRejestrze = wpis ? { id: wpis.id, dataOtrzymania: wpis.dataOtrzymania, instalator: wpis.instalator, plikNazwa: wpis.plikNazwa, wyslano: wpis.wyslanoDoVarmero } : null;
  k.problemy = kontrolaZgodnosciZVarmero(k, dane, odczytJest);
  if (wpis && wpis.plikId) {
    problem_(k.problemy, 'ostrzezenie', 'Protokół dla tego zlecenia został już zarejestrowany' + (wpis.dataOtrzymania ? ' ' + dataPL(wpis.dataOtrzymania) : '') + (wpis.plikNazwa ? ' (plik „' + wpis.plikNazwa + '”)' : '') + '. Nowy zastąpi poprzedni wpis.');
  }
  return k;
}

export async function analizujProtokol(u, d) {
  const bajty = bajtyPdf(d.pdfBase64);
  const hash = await sha256Hex(bajty);
  const rejestr = await wczytajTabele('uruchomienia');
  const plik = analizujNazwePliku(d.nazwaPliku);
  let problemy = [];

  const duplikat = rejestr.find((r) => r.plikHash === hash);
  if (duplikat) problem_(problemy, 'blad', 'Ten sam plik został już zarejestrowany: ' + (duplikat.adres || duplikat.nrZlecenia) + (duplikat.dataOtrzymania ? ', odebrany ' + dataPL(duplikat.dataOtrzymania) : '') + '.');

  // odczyt skanu (pamięć podręczna 6 h – ponowna analiza tego samego pliku nie kosztuje drugi raz)
  let odczyt = null, odczytInfo = null;
  const kluczPamieci = 'odczyt_' + hash.slice(0, 40) + (d.dokladnie ? '_d' : '');
  const kluczClaude = await czyUstawione('ANTHROPIC_API_KEY');
  if (!d.pominOdczyt) {
    const zPamieci = await pamiecPobierz(kluczPamieci);
    if (zPamieci) {
      odczytInfo = bezpiecznyJSON(zPamieci, null);
    } else if (kluczClaude) {
      try {
        odczytInfo = await odczytajProtokolClaude(d.pdfBase64, !!d.dokladnie);
        await pamiecZapisz(kluczPamieci, JSON.stringify(odczytInfo), 6 * 3600);
        await zapiszHistorie(u.email, 'odczyt skanu', d.nazwaPliku, 'ok', { model: odczytInfo.model, kosztUSD: odczytInfo.kosztUSD });
      } catch (e) {
        odczytInfo = { blad: e.message };
      }
    }
    odczyt = odczytInfo && odczytInfo.odczyt ? odczytInfo.odczyt : null;
  }
  const dane = daneZOdczytu(odczyt);
  problemy = problemy.concat(kontrolaDokumentu(odczyt));

  const adresy = [];
  if (plik.numer) adresy.push(plik.adres + (plik.gmina ? ' ' + plik.gmina : ''));
  if (dane.ulicaNr) { adresy.push(dane.ulicaNr); if (dane.miejscowosc) adresy.push(dane.miejscowosc + ' ' + dane.ulicaNr); }
  if (d.adresRecznie) adresy.push(d.adresRecznie);
  const znalezieni = await szukajZlecenVarmero({ snWewn: dane.snWewn ? [dane.snWewn] : [], snZewn: dane.snZewn || [], adresy });
  if (d.nrZleceniaRecznie) {
    const zr = await zlecenieWgNumeru(String(d.nrZleceniaRecznie).trim());
    if (zr && !znalezieni.some((x) => x.zlecenie.id === zr.id)) znalezieni.push({ zlecenie: zr, powody: ['numer zlecenia wpisany ręcznie'] });
  }
  const kandydaci = (await Promise.all(znalezieni.slice(0, 8).map((z) => przygotujKandydata(z, dane, plik, !!odczyt, rejestr))))
    .sort((a, b) => b.ocena.wynik - a.ocena.wynik);
  const wybor = wybierzKandydata(kandydaci);
  const wybrany = kandydaci.find((k) => k.taskId === wybor.taskId);
  const inwestycje = await wczytajTabele('inwestycje');
  const instalatorzy = await wczytajTabele('instalatorzy');

  return {
    hash,
    plik,
    odczyt,
    odczytInfo: odczytInfo ? { model: odczytInfo.model, kosztUSD: odczytInfo.kosztUSD, blad: odczytInfo.blad || null } : { wylaczony: !kluczClaude },
    dane,
    problemyDokumentu: problemy,
    kandydaci,
    wybranyTaskId: wybor.taskId,
    powodBrakuWyboru: wybor.powod,
    propozycja: {
      instalatorId: zaproponujInstalatora(dane.podpisSerwisu, instalatorzy),
      inwestycjaId: wybrany ? inwestycjaDlaGminy(wybrany.gmina, inwestycje) : (plik.gmina ? inwestycjaDlaGminy(plik.gmina, inwestycje) : ''),
      dataOtrzymania: dzisISO(),
      dataUruchomienia: dane.dataUruchomienia || ''
    }
  };
}

/* ---------- Dysk ---------- */

export function nazwaBezpieczna(s) {
  return String(s || '').replace(/[\\\/:*?"<>|#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'bez adresu';
}

/** PDF trafia do <folder inwestycji>/<adres>/<adres> – protokół uruchomienia Varmero.pdf (nigdy nie nadpisuje). */
async function zapiszPdfNaDysku(inw, adresFolderu, bajty) {
  let baza = (inw && inw.folderId) || await ustawienie('FOLDER_ID');
  if (!baza) {
    throw new BladAplikacji('Nie ustawiono folderu na protokoły PDF. Administrator musi wskazać folder na Dysku (Ustawienia administratora albo inwestycja).', 'brak_konfiguracji');
  }
  if (inw && !inw.folderId) baza = await podfolder(baza, nazwaBezpieczna(inw.nazwa));
  // istniejący folder adresu, nawet zapisany trochę inaczej („Polna, 5” / „Polna 5”) – bez dublowania folderów
  const pomijane = inw ? [inw.nazwa].concat(Array.isArray(inw.gminy) ? inw.gminy : listaZTekstu(inw.gminy)) : [];
  const pasujace = (await podfoldery(baza)).filter((f) => tenSamAdres(f.name, adresFolderu, pomijane));
  const dokladny = pasujace.find((f) => f.name === nazwaBezpieczna(adresFolderu));
  const folder = (dokladny || pasujace[0] || {}).id || await podfolder(baza, nazwaBezpieczna(adresFolderu));
  const rdzen = nazwaBezpieczna(adresFolderu) + ' – protokół uruchomienia Varmero';
  let nazwa = rdzen + '.pdf', n = 2;
  while (await plikIstnieje(folder, nazwa)) nazwa = rdzen + ' (' + (n++) + ').pdf';
  const f = await utworzPlik(folder, nazwa, bajty, 'application/pdf');
  return { id: f.id, nazwa, url: f.webViewLink || '' };
}

/* ---------- 2. rejestracja odbioru ---------- */

export async function zarejestrujOdbior(u, d) {
  const bajty = bajtyPdf(d.pdfBase64);
  const hash = await sha256Hex(bajty);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.dataOtrzymania || '')) throw new BladAplikacji('Podaj datę otrzymania protokołu.', 'zle_dane');
  if (d.dataUruchomienia && !/^\d{4}-\d{2}-\d{2}$/.test(d.dataUruchomienia)) throw new BladAplikacji('Nieprawidłowa data uruchomienia.', 'zle_dane');
  const inst = await instalator(d.instalatorId);
  if (!inst) throw new BladAplikacji('Wskaż instalatora, od którego jest protokół.', 'zle_dane');
  if (!d.taskId) throw new BladAplikacji('Wybierz zlecenie Varmero, do którego należy protokół.', 'zle_dane');

  // świeży stan zlecenia z portalu – i potwierdzenie, że to to samo zlecenie
  const z = await zlecenieWgNumeru(d.nrZlecenia);
  if (!z || z.id !== d.taskId) throw new BladAplikacji('Nie znalazłem w Varmero zlecenia ' + d.nrZlecenia + '. Odśwież analizę.', 'zle_dane');
  if (z.taskTypeKey !== 'tt_start') throw new BladAplikacji('Zlecenie ' + d.nrZlecenia + ' nie jest zleceniem pierwszego uruchomienia.', 'zle_dane');
  const s = skrotZlecenia(z);

  // wiersz w tabeli inwestycji szukamy PRZED zapisem PDF – folder ma nazwę adresu z tabeli (jak w biurze)
  const obecnyWstepnie = await znajdzRekord('uruchomienia', d.taskId);
  const inwWstepnie = await inwestycja(d.inwestycjaId || (obecnyWstepnie && obecnyWstepnie.inwestycjaId));
  let wstepne = null;
  if (inwWstepnie && inwWstepnie.kolAdres && inwWstepnie.arkuszId) {
    try {
      const wiersze = await wierszeInwestycji(inwWstepnie);
      const cel = d.wiersz ? { wiersz: parseInt(d.wiersz, 10), kandydaci: [] } :
        dopasujWiersz(wiersze, { adres: s.adres, ulica: s.ulica, nrDomu: s.nrDomu, gmina: s.gmina, klient: d.klient || (obecnyWstepnie && obecnyWstepnie.klient), adresArkusza: obecnyWstepnie && obecnyWstepnie.arkuszAdres });
      wstepne = { wiersze, cel };
    } catch (e) {
      if (e.kod === 'google_token') throw e;
      wstepne = { blad: e.message };
    }
  }
  const wierszArk = wstepne && wstepne.cel && wstepne.cel.wiersz ? wstepne.wiersze.find((x) => x.wiersz === wstepne.cel.wiersz) : null;

  const wynik = await zBlokada(async () => {
    const rejestr = await wczytajTabele('uruchomienia');
    const dupl = rejestr.find((r) => r.plikHash === hash && r.id !== d.taskId);
    if (dupl) throw new BladAplikacji('Ten sam plik jest już zarejestrowany pod adresem ' + (dupl.adres || dupl.nrZlecenia) + '.', 'duplikat');
    const obecny = await znajdzRekord('uruchomienia', d.taskId);
    if (obecny && obecny.plikId && !d.zastapPoprzedni) {
      throw new BladAplikacji('Dla tego zlecenia jest już zarejestrowany protokół (' + (obecny.plikNazwa || '') + ', ' + dataPL(obecny.dataOtrzymania) + '). Zaznacz „zastąp poprzedni”, jeśli to poprawiona wersja.', 'duplikat');
    }
    const inw = await inwestycja(d.inwestycjaId || (obecny && obecny.inwestycjaId));
    const adresFolderu = (wierszArk && wierszArk.adres) || (obecny && obecny.arkuszAdres) || s.adres;
    const pdf = await zapiszPdfNaDysku(inw, adresFolderu, bajty);

    const problemy = (d.problemy || []).slice(0, 40).map((p) => ({ poziom: p.poziom, tekst: String(p.tekst).slice(0, 300), strona: p.strona || null }));
    const zm = polaZeZlecenia(s);
    zm.id = d.taskId;
    zm.adres = (obecny && obecny.adres) || s.adres;
    zm.inwestycjaId = inw ? inw.id : (obecny && obecny.inwestycjaId) || '';
    zm.instalatorId = inst.id;
    zm.instalator = inst.nazwisko;
    zm.wykonawca = inst.podwykonawca === 'tak' ? 'podwykonawca' : 'FlexiPower';
    zm.dataOtrzymania = d.dataOtrzymania;
    zm.dataUruchomienia = d.dataUruchomienia || '';
    zm.kompletnosc = problemy.some((p) => p.poziom === 'blad') ? 'braki' : (d.sprawdzonoRecznie ? 'sprawdzony ręcznie' : 'kompletny');
    zm.problemy = problemy;
    zm.plikId = pdf.id; zm.plikNazwa = pdf.nazwa; zm.plikHash = hash;
    zm.zrodlo = 'aplikacja';
    if (d.klient) zm.klient = String(d.klient).slice(0, 200);
    if (d.model) zm.model = normalizujModel(d.model) || d.model;
    if (d.internet) zm.internet = d.internet;
    if (d.uwagi != null) zm.uwagi = String(d.uwagi).slice(0, 1000);
    const rekord = await zapiszRekord('uruchomienia', zm, u.email);
    await zapiszHistorie(u.email, 'odbiór protokołu', d.taskId, 'ok', { adres: zm.adres, instalator: inst.nazwisko, data: d.dataOtrzymania, plik: pdf.nazwa, kompletnosc: zm.kompletnosc });
    return { rekord, pdf, inw };
  });

  // zapis w tabeli inwestycji (poza blokadą rejestru – inny plik)
  const arkusz = wynik.inw && wynik.inw.kolProtokol ? await zapiszOdbiorDoTabeli(u, wynik.rekord, wynik.inw, d.wiersz, wstepne) :
    { status: 'brak_konfiguracji', powod: wynik.inw ? 'Inwestycja nie ma ustawionej kolumny protokołu.' : 'Nie przypisano inwestycji – wybierz ją, żeby zapisać odbiór w tabeli.' };
  wyczyscPamiecTabel();
  return { rekord: publicznyWpis(await znajdzRekord('uruchomienia', wynik.rekord.id)), pdf: wynik.pdf, arkusz };
}

/** Wpis „Nazwisko – data otrzymania” w tabeli inwestycji; wybór wiersza automatyczny tylko gdy pewny. */
async function zapiszOdbiorDoTabeli(u, rekord, inw, wierszRecznie, wstepne) {
  let wynik;
  try {
    if (wstepne && wstepne.blad) throw new BladAplikacji(wstepne.blad, 'arkusz');
    const wiersze = wstepne ? wstepne.wiersze : await wierszeInwestycji(inw);
    const cel = wstepne ? wstepne.cel : wierszRecznie ? { wiersz: parseInt(wierszRecznie, 10), kandydaci: [] } :
      dopasujWiersz(wiersze, { adres: rekord.adres, ulica: rekord.ulica, nrDomu: rekord.nrDomu, gmina: rekord.gmina, klient: rekord.klient, adresArkusza: rekord.arkuszAdres });
    if (!cel.wiersz) {
      wynik = { status: 'do_wyboru', kandydaci: cel.kandydaci, powod: cel.kandydaci.length ? 'Kilka wierszy pasuje lub dopasowanie jest niepewne – wskaż właściwy wiersz.' : 'Nie znalazłem tego adresu w tabeli inwestycji – wskaż wiersz ręcznie.' };
    } else {
      const w = wiersze.find((x) => x.wiersz === cel.wiersz);
      if (!w) throw new BladAplikacji('W tabeli inwestycji nie ma wiersza ' + cel.wiersz + ' z danymi.', 'zle_dane');
      const tekst = tekstOdbioru(rekord.instalator, rekord.dataOtrzymania);
      wynik = await zapiszOdbiorWArkuszu(inw, w.wiersz, tekst, { oczekiwanyAdres: w.adres, nadpiszWpisAplikacji: rekord.arkuszKomorka === literaKolumny(numerKolumny(inw.kolProtokol)) + w.wiersz });
      Object.assign(wynik, { wiersz: w.wiersz, adres: w.adres, klient: w.klient, tekst });
      await zBlokada(() => zapiszRekord('uruchomienia', {
        id: rekord.id, arkuszStatus: wynik.status === 'zajete' ? 'zajęte' : 'zapisano', arkuszKomorka: wynik.komorka,
        arkuszAdres: w.adres, arkuszKlient: w.klient, arkuszGmina: w.gmina || ''
      }, u.email));
      await zapiszHistorie(u.email, 'zapis w tabeli inwestycji', rekord.id, wynik.status, { inwestycja: inw.nazwa, komorka: wynik.komorka, tekst, poprzednio: wynik.poprzednio || '' });
    }
  } catch (e) {
    if (!(e instanceof BladAplikacji)) console.error(e);
    wynik = { status: 'blad', powod: e.message, kod: e.kod || '' };
    await zBlokada(() => zapiszRekord('uruchomienia', { id: rekord.id, arkuszStatus: 'błąd' }, u.email)).catch(() => {});
    await zapiszHistorie(u.email, 'zapis w tabeli inwestycji', rekord.id, 'błąd', e.message);
  }
  return wynik;
}

export async function zapiszWTabeli(u, d) {
  const rekord = await znajdzRekord('uruchomienia', d.id);
  if (!rekord) throw new BladAplikacji('Nie ma takiego wpisu w rejestrze.', 'zle_dane');
  if (!rekord.instalator || !rekord.dataOtrzymania) throw new BladAplikacji('Najpierw uzupełnij instalatora i datę otrzymania protokołu.', 'zle_dane');
  const inw = await inwestycja(d.inwestycjaId || rekord.inwestycjaId);
  if (!inw) throw new BladAplikacji('Wpis nie ma przypisanej inwestycji.', 'zle_dane');
  if (d.inwestycjaId && d.inwestycjaId !== rekord.inwestycjaId) await zBlokada(() => zapiszRekord('uruchomienia', { id: rekord.id, inwestycjaId: inw.id }, u.email));
  const wynik = await zapiszOdbiorDoTabeli(u, rekord, inw, d.wiersz);
  if (wynik.kod === 'google_token') throw new BladAplikacji(wynik.powod, 'google_token');
  return wynik;
}

/* ---------- 3. wysyłka do Varmero ---------- */

export async function wyslijDoVarmero(u, d) {
  if (d.potwierdzam !== true) throw new BladAplikacji('Wysyłka do Varmero wymaga potwierdzenia.', 'zle_dane');
  const rekord = await znajdzRekord('uruchomienia', d.id);
  if (!rekord || !rekord.taskId) throw new BladAplikacji('Nie ma takiego wpisu w rejestrze.', 'zle_dane');
  if (!rekord.plikId) throw new BladAplikacji('Najpierw zarejestruj odbiór protokołu (PDF).', 'zle_dane');
  if (rekord.kompletnosc === 'braki' && d.wysylamMimoBrakow !== true) {
    throw new BladAplikacji('Protokół ma braki. Wyślij go tylko, jeśli sprawdziłeś dokument i świadomie potwierdzisz wysyłkę mimo braków.', 'braki');
  }
  const notatka = String(d.notatka || await ustawienie('NOTATKA', KONFIG.DOMYSLNA_NOTATKA)).trim();
  const notatkaWewn = String(d.notatkaWewn || await ustawienie('NOTATKA_WEWN', KONFIG.DOMYSLNA_NOTATKA)).trim();
  if (!notatka || !notatkaWewn) throw new BladAplikacji('Notatka i notatka wewnętrzna nie mogą być puste.', 'zle_dane');

  // zabezpieczenie przed podwójnym kliknięciem / dwiema osobami naraz
  const flaga = 'wysylka_' + rekord.taskId;
  const znak = await zajmij(flaga, 300);
  if (!znak) throw new BladAplikacji('Ten protokół jest właśnie wysyłany do Varmero.', 'zajete');
  try {
    const z = await zlecenieWgNumeru(rekord.nrZlecenia);
    if (!z || z.id !== rekord.taskId) throw new BladAplikacji('Nie znalazłem zlecenia ' + rekord.nrZlecenia + ' w Varmero.', 'varmero');
    if (z.taskTypeKey !== 'tt_start') throw new BladAplikacji('To nie jest zlecenie pierwszego uruchomienia – nic nie wysłano.', 'varmero');
    if (STATUSY_DO_OBSLUGI.indexOf(z.taskStatusKey) < 0) {
      await zBlokada(() => zapiszRekord('uruchomienia', { id: rekord.id, statusVarmero: z.taskStatusKey }, u.email));
      throw new BladAplikacji('Zlecenie ma już status „' + (STATUSY_VARMERO[z.taskStatusKey] || z.taskStatusKey) + '” – nic nie wysłano.', 'varmero');
    }
    const bajty = await pobierzPlik(rekord.plikId);
    if (await sha256Hex(bajty) !== rekord.plikHash) throw new BladAplikacji('Plik protokołu na Dysku zmienił się od rejestracji – zarejestruj odbiór ponownie.', 'zle_dane');
    // jak w procedurze: skan opisany adresem i gminą, np. „Dolna Wieś 21A gm. Testowo.pdf”
    const nazwaWPortalu = nazwaBezpieczna(rekord.adres || rekord.arkuszAdres) + (rekord.gmina ? ' gm. ' + nazwaBezpieczna(rekord.gmina) : '') + '.pdf';

    const juzJest = (z.files || []).some((f) => f.fileName === nazwaWPortalu);
    const idPliku = juzJest ? '(był już w zleceniu)' : await wyslijPlikDoZleceniaVarmero(z.id, nazwaWPortalu, bajty);
    try {
      await zakonczUruchomienieVarmero(z.id, notatka, notatkaWewn);
    } catch (e) {
      await zapiszHistorie(u.email, 'wysyłka do Varmero', rekord.id, 'błąd', { etap: 'zmiana statusu', plik: idPliku, blad: e.message });
      throw new BladAplikacji('Plik dodano do zlecenia, ale portal nie przyjął zmiany statusu: ' + e.message + ' Spróbuj ponownie – pliku nie wyślę drugi raz.', 'varmero');
    }
    let zgody = null;
    if (typeof d.zgodaMonitorowanie === 'boolean' && typeof d.zgodaZdalnyDostep === 'boolean') {
      try { await ustawZgodyVarmero(z.deviceId, d.zgodaMonitorowanie, d.zgodaZdalnyDostep); zgody = { monitorowanie: d.zgodaMonitorowanie, zdalnyDostep: d.zgodaZdalnyDostep }; }
      catch (e3) { zgody = { blad: e3.message }; }
    }
    // weryfikacja: świeży odczyt zlecenia
    const po = await zlecenieWgNumeru(rekord.nrZlecenia);
    const ok = !!(po && po.taskStatusKey === 'ts_completed' && (po.files || []).some((f) => f.fileName === nazwaWPortalu));
    const teraz = terazISO();
    await zBlokada(() => zapiszRekord('uruchomienia', {
      id: rekord.id, statusVarmero: po ? po.taskStatusKey : rekord.statusVarmero, statusZmiana: po ? po.dateOfChange : '',
      plikiVarmero: po ? String((po.files || []).length) : rekord.plikiVarmero, wyslanoDoVarmero: teraz, wyslal: u.email, zrodlo: 'aplikacja'
    }, u.email));
    await zapiszHistorie(u.email, 'wysyłka do Varmero', rekord.id, ok ? 'ok' : 'do sprawdzenia', {
      zlecenie: rekord.nrZlecenia, plik: nazwaWPortalu, status: po && po.taskStatusKey, notatka, notatkaWewn, zgody
    });
    return {
      ok, status: po ? po.taskStatusKey : '', statusNazwa: po ? STATUSY_VARMERO[po.taskStatusKey] : '',
      nrZlecenia: rekord.nrZlecenia, plik: nazwaWPortalu, zgody,
      komunikat: ok ? 'Gotowe: zlecenie ' + rekord.nrZlecenia + ' ma status „Zakończone” i czeka na weryfikację OEM.' :
        'Wysłano, ale portal pokazuje status „' + (po ? STATUSY_VARMERO[po.taskStatusKey] : '?') + '” – sprawdź zlecenie w Varmero.'
    };
  } finally {
    await zwolnij(flaga, znak);
  }
}

/* ---------- rejestr dla przeglądarki ---------- */

export function publicznyWpis(r) {
  if (!r) return null;
  const o = {};
  KOLUMNY_URUCHOMIEN.forEach((k) => { o[k] = r[k] == null ? '' : r[k]; });
  o.problemy = bezpiecznyJSON(r.problemy, []);
  o.etap = etapWpisu(r);
  o.statusNazwa = STATUSY_VARMERO[r.statusVarmero] || r.statusVarmero || '';
  return o;
}

/** Edycja pól wpisu z rejestru (instalator, daty, uwagi, rozliczenie) – z kontrolą wersji. */
const POLA_EDYTOWALNE = ['instalatorId', 'dataOtrzymania', 'dataUruchomienia', 'klient', 'model', 'uwagi', 'inwestycjaId',
  'zestawienieData', 'zgodaFv', 'zgodaFvData', 'nrFaktury', 'kompletnosc', 'internet'];

export function edytujWpis(u, d) {
  return zBlokada(async () => {
    const r = await znajdzRekord('uruchomienia', d.id);
    if (!r) throw new BladAplikacji('Nie ma takiego wpisu w rejestrze.', 'zle_dane');
    const zm = { id: r.id };
    POLA_EDYTOWALNE.forEach((k) => { if (d.zmiany && d.zmiany[k] !== undefined) zm[k] = String(d.zmiany[k]).slice(0, 500); });
    ['dataOtrzymania', 'dataUruchomienia', 'zestawienieData', 'zgodaFvData'].forEach((k) => {
      if (zm[k] && !/^\d{4}-\d{2}-\d{2}$/.test(zm[k])) throw new BladAplikacji('Nieprawidłowa data.', 'zle_dane');
    });
    if (zm.zgodaFv && ['', 'tak', 'nie'].indexOf(zm.zgodaFv) < 0) throw new BladAplikacji('Nieprawidłowa wartość zgody na fakturę.', 'zle_dane');
    if (zm.instalatorId !== undefined) {
      const inst = await instalator(zm.instalatorId);
      zm.instalator = inst ? inst.nazwisko : '';
      zm.wykonawca = inst ? (inst.podwykonawca === 'tak' ? 'podwykonawca' : 'FlexiPower') : '';
    }
    if (zm.nrFaktury && r.zgodaFv !== 'tak' && zm.zgodaFv !== 'tak') {
      throw new BladAplikacji('Numer faktury można wpisać dopiero po zgodzie OEM na fakturę.', 'zle_dane');
    }
    const nowy = await zapiszRekord('uruchomienia', zm, u.email, { oczekiwanaWersja: d.wersja });
    await zapiszHistorie(u.email, 'edycja wpisu', r.id, 'ok', zm);
    return publicznyWpis(nowy);
  });
}

/** Zmiana etapu rozliczenia dla wielu adresów naraz (zestawienie wysłane / zgoda OEM / faktura). */
export async function rozliczenieHurtem(u, d) {
  const ids = [...new Set((d.ids || []).map(String))];
  if (!ids.length) throw new BladAplikacji('Nie zaznaczono żadnego adresu.', 'zle_dane');
  const data = d.data || dzisISO();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new BladAplikacji('Nieprawidłowa data.', 'zle_dane');
  return zBlokada(async () => {
    const zmiany = [];
    for (const id of ids) {
      const r = await znajdzRekord('uruchomienia', id);
      if (!r) continue;
      if (d.rodzaj === 'zestawienie') zmiany.push({ id, zestawienieData: data });
      else if (d.rodzaj === 'zgoda') zmiany.push({ id, zgodaFv: 'tak', zgodaFvData: data });
      else if (d.rodzaj === 'faktura') {
        if (r.zgodaFv !== 'tak') throw new BladAplikacji('Adres ' + (r.adres || id) + ' nie ma zgody OEM na fakturę – najpierw oznacz zgodę.', 'zle_dane');
        if (!d.nrFaktury) throw new BladAplikacji('Podaj numer faktury.', 'zle_dane');
        zmiany.push({ id, nrFaktury: String(d.nrFaktury).slice(0, 60) });
      } else throw new BladAplikacji('Nieznany rodzaj zmiany.', 'zle_dane');
    }
    await zapiszRekordyHurtem('uruchomienia', zmiany, u.email);
    await zapiszHistorie(u.email, 'rozliczenie: ' + d.rodzaj, '', 'ok', { ile: zmiany.length, data, nrFaktury: d.nrFaktury || '' });
    return { zmieniono: zmiany.length };
  });
}

export function publicznaInwestycja(i) {
  return {
    id: i.id, nazwa: i.nazwa, gminy: listaZTekstu(i.gminy), arkuszId: i.arkuszId, arkuszUrl: i.arkuszUrl, arkuszNazwa: i.arkuszNazwa,
    karta: i.karta, wierszNaglowka: i.wierszNaglowka, pierwszyWiersz: i.pierwszyWiersz, kolKlient: i.kolKlient, kolAdres: i.kolAdres,
    kolGmina: i.kolGmina, kolProtokol: i.kolProtokol, folderId: i.folderId, aktywna: i.aktywna !== 'nie', uwagi: i.uwagi || '', wersja: i.wersja
  };
}

/**
 * Dane do zestawienia dla OEM (Excel buduje przeglądarka). Wiersze: uruchomienia inwestycji
 * z protokołem w Varmero (własne i podwykonawcy), niezafakturowane. Nazwiska i adresy – jak
 * w tabeli inwestycji, gdy uda się dopasować wiersz (tak jak w zestawieniach Biała/Galewice).
 */
export async function daneZestawienia(u, d) {
  const inw = await inwestycja(d.inwestycjaId);
  if (!inw) throw new BladAplikacji('Wybierz inwestycję.', 'zle_dane');
  const gminy = listaZTekstu(inw.gminy);
  const rekordy = (await wczytajTabele('uruchomienia')).filter((r) => r.inwestycjaId === inw.id);
  let wierszeArk = [];
  let bladArkusza = '';
  if (inw.arkuszId && inw.kolAdres) {
    try { wierszeArk = await wierszeInwestycji(inw); } catch (e) { if (e.kod === 'google_token') throw e; bladArkusza = e.message; }
  }
  const uzupelnienia = [];
  const lista = rekordy.map((r) => {
    let ark = null;
    if (wierszeArk.length && !r.arkuszAdres) {
      const dop = dopasujWiersz(wierszeArk, { adres: r.adres, ulica: r.ulica, nrDomu: r.nrDomu, gmina: r.gmina, klient: r.klient });
      if (dop.wiersz) {
        ark = wierszeArk.find((w) => w.wiersz === dop.wiersz);
        uzupelnienia.push({ id: r.id, arkuszAdres: ark.adres, arkuszKlient: ark.klient, arkuszGmina: ark.gmina || '' });
      }
    }
    // Gmina w zestawieniu: z tabeli inwestycji (kolumna gminy), a gdy jej nie ma – główna (pierwsza) gmina
    // inwestycji. Dalsze pozycje listy gmin to często tylko inne zapisy z Varmero (np. wieś wpisana jako miasto).
    const gmina = (ark && ark.gmina) || r.arkuszGmina ||
      (inw.kolGmina ? (gminy.find((g) => gminaPasuje(r.gmina, [g])) || String(r.gmina || '').trim()) : gminy[0]);
    const w = publicznyWpis(r);
    w.excel = {
      gmina,
      klient: (ark && ark.klient) || r.arkuszKlient || r.klient || '',
      adres: (ark && ark.adres) || r.arkuszAdres || r.adres || '',
      model: r.model || '',
      uwagi: r.uwagi || ''
    };
    return w;
  });
  if (uzupelnienia.length) await zBlokada(() => zapiszRekordyHurtem('uruchomienia', uzupelnienia, u.email));
  return {
    inwestycja: publicznaInwestycja(inw), wiersze: lista, bladArkusza,
    oem: { email: await ustawienie('OEM_EMAIL', KONFIG.OEM_EMAIL), osoba: await ustawienie('OEM_OSOBA', KONFIG.OEM_OSOBA) }
  };
}

/** PDF z rejestru (podgląd) albo protokół dołączony w portalu przez kogoś innego. */
export async function pobierzProtokol(u, d) {
  const r = await znajdzRekord('uruchomienia', d.id);
  if (!r) throw new BladAplikacji('Nie ma takiego wpisu w rejestrze.', 'zle_dane');
  if (r.plikId) {
    const b = await pobierzPlik(r.plikId);
    return { nazwa: r.plikNazwa, pdfBase64: Buffer.from(b).toString('base64'), zrodlo: 'Dysk' };
  }
  const z = r.nrZlecenia ? await zlecenieWgNumeru(r.nrZlecenia) : null;
  const pdfy = z ? (z.files || []).filter((f) => /pdf/i.test(f.mimeType || '') || /\.pdf$/i.test(f.fileName || '')) : [];
  if (!pdfy.length) throw new BladAplikacji('Brak protokołu – ani w rejestrze, ani w zleceniu Varmero.', 'brak');
  const f = pdfy[pdfy.length - 1];
  return { nazwa: f.fileName, pdfBase64: Buffer.from(await pobierzPlikVarmero(f.downloadLink)).toString('base64'), zrodlo: 'Varmero' };
}

/**
 * Rozpoznanie instalatora z protokołu dodanego poza aplikacją (np. przez podwykonawcę):
 * pobiera PDF z portalu, odczytuje podpis firmy serwisowej i proponuje osobę. Nic nie zapisuje.
 */
export async function rozpoznajInstalatoraZVarmero(u, d) {
  const p = await pobierzProtokol(u, d);
  const o = await odczytajProtokolClaude(p.pdfBase64, false);
  const dane = daneZOdczytu(o.odczyt);
  return {
    podpis: dane.podpisSerwisu, instalatorId: zaproponujInstalatora(dane.podpisSerwisu, await wczytajTabele('instalatorzy')),
    dataUruchomienia: dane.dataUruchomienia, problemy: kontrolaDokumentu(o.odczyt), kosztUSD: o.kosztUSD
  };
}

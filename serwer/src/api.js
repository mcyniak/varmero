/**
 * Akcje API. Strona (GitHub Pages) wysyła POST z treścią JSON { akcja, sesja, dane, google }
 * jako text/plain (bez preflight CORS). Odpowiedź: { ok: true, wynik } albo { ok: false, blad, kod }.
 */
import { KONFIG, STATUSY_VARMERO, ETAPY } from './konfig.js';
import { kontekst } from './kontekst.js';
import { BladAplikacji, bezpiecznyJSON, idZLinkuGoogle, listaZTekstu, normalizuj, nowyId, numerKolumny, terazISO } from './narzedzia.js';
import {
  wczytajTabele, znajdzRekord, zapiszRekord, zapiszRekordyHurtem, usunRekord, zBlokada, zapiszHistorie, ostatniaHistoria,
  ustawienie, zapiszUstawienie, czyUstawione, USTAWIENIA_JAWNE, USTAWIENIA_TAJNE
} from './baza.js';
import { zalogujTokenemGoogle, sprawdzSesje, wymagajAdmina, wlasciciel, clientIdGoogle, kontoFirmowe } from './dostep.js';
import { PYTANIA_KONTROLNE } from './odczyt.js';
import { listaZlecenVarmero, zapomnijTokenVarmero } from './varmero.js';
import { idArkuszaZLinku, kartyArkusza, strukturaKarty, wierszeInwestycji, dopasujWiersz, przygotujKolumneProtokolu } from './arkusze.js';
import { metaArkusza, czyFolder } from './google.js';
import { synchronizujStatusy, inwestycjaDlaGminy } from './synchronizacja.js';
import {
  analizujProtokol, zarejestrujOdbior, wyslijDoVarmero, pobierzProtokol, rozpoznajInstalatoraZVarmero, edytujWpis,
  zapiszWTabeli, rozliczenieHurtem, daneZestawienia, publicznyWpis, publicznaInwestycja
} from './przeplywy.js';

const AKCJE_BEZ_SESJI = new Set(['logowanie', 'stan']);
const AKCJE_ADMINA = new Set([
  'ustawienia.pobierz', 'ustawienia.zapisz', 'uzytkownicy.lista', 'uzytkownicy.zapisz',
  'uzytkownicy.usun', 'historia', 'inwestycje.przygotujKolumne', 'ustawienia.testVarmero'
]);
const UKRYTE = '••••••';

export async function obsluzZapytanie(z) {
  let u = null;
  try {
    if (!AKCJE_BEZ_SESJI.has(z.akcja)) {
      u = await sprawdzSesje(z.sesja);
      if (AKCJE_ADMINA.has(z.akcja)) wymagajAdmina(u);
    }
    const fn = Object.prototype.hasOwnProperty.call(AKCJE, z.akcja) ? AKCJE[z.akcja] : null;
    if (!fn) throw new BladAplikacji('Nieznana akcja: ' + z.akcja, 'zle_dane');
    return { ok: true, wynik: await fn(u, z.dane || {}) };
  } catch (e) {
    const znany = e instanceof BladAplikacji;
    if (!znany) {
      console.error(z.akcja + ': ' + ((e && e.stack) || e));
      await zapiszHistorie(u && u.email, z.akcja, '', 'błąd', String((e && e.message) || e)).catch(() => {});
    }
    return {
      ok: false, kod: znany ? e.kod : 'wewnetrzny', szczegoly: znany ? e.szczegoly : null,
      blad: znany ? e.message : 'Wystąpił nieoczekiwany błąd serwera. Spróbuj ponownie, a jeśli się powtórzy – zgłoś administratorowi. (' + String((e && e.message) || e).slice(0, 200) + ')'
    };
  }
}

/* ---------- widoki publiczne ---------- */

function publicznyInstalator(i) {
  return {
    id: i.id, imie: i.imie, nazwisko: i.nazwisko, firma: i.firma || '', podwykonawca: i.podwykonawca === 'tak',
    telefon: i.telefon || '', aliasy: i.aliasy || '', aktywny: i.aktywny !== 'nie', wersja: i.wersja
  };
}

async function stanKonfiguracji() {
  return {
    kluczSerwera: String(kontekst().env.KLUCZ_GLOWNY || '').length >= 32,
    folder: await czyUstawione('FOLDER_ID'),
    varmero: (await czyUstawione('VARMERO_EMAIL')) && (await czyUstawione('VARMERO_PASSWORD')),
    odczytSkanow: await czyUstawione('ANTHROPIC_API_KEY'),
    synchronizacja: bezpiecznyJSON(await ustawienie('OSTATNIA_SYNCHRONIZACJA'), null)
  };
}

/* ---------- akcje ---------- */

const AKCJE = {
  stan: async () => ({ wersja: KONFIG.WERSJA, googleClientId: clientIdGoogle() }),

  logowanie: (u, d) => zalogujTokenemGoogle(d.googleToken),

  start: async (u) => ({
    uzytkownik: u, wersja: KONFIG.WERSJA, konfiguracja: await stanKonfiguracji(),
    statusy: STATUSY_VARMERO, etapy: ETAPY, pytania: PYTANIA_KONTROLNE,
    inwestycje: (await wczytajTabele('inwestycje')).map(publicznaInwestycja),
    instalatorzy: (await wczytajTabele('instalatorzy')).map(publicznyInstalator),
    notatka: await ustawienie('NOTATKA', KONFIG.DOMYSLNA_NOTATKA), notatkaWewn: await ustawienie('NOTATKA_WEWN', KONFIG.DOMYSLNA_NOTATKA),
    oem: { email: await ustawienie('OEM_EMAIL', KONFIG.OEM_EMAIL), osoba: await ustawienie('OEM_OSOBA', KONFIG.OEM_OSOBA) },
    nadawca: await ustawienie('NADAWCA_NAZWA', '')
  }),

  rejestr: async () => ({
    wpisy: (await wczytajTabele('uruchomienia')).map(publicznyWpis),
    synchronizacja: bezpiecznyJSON(await ustawienie('OSTATNIA_SYNCHRONIZACJA'), null)
  }),

  'protokol.analizuj': analizujProtokol,
  'protokol.zarejestruj': zarejestrujOdbior,
  'protokol.wyslij': wyslijDoVarmero,
  'protokol.pobierz': pobierzProtokol,
  'protokol.rozpoznajInstalatora': rozpoznajInstalatoraZVarmero,
  'wpis.edytuj': edytujWpis,
  'wpis.zapiszWTabeli': zapiszWTabeli,
  'wpis.kandydaciWierszy': async (u, d) => {
    const r = await znajdzRekord('uruchomienia', d.id);
    const inw = (d.inwestycjaId || (r && r.inwestycjaId)) ? await znajdzRekord('inwestycje', d.inwestycjaId || r.inwestycjaId) : null;
    if (!r || !inw) throw new BladAplikacji('Brak wpisu albo inwestycji.', 'zle_dane');
    const wiersze = await wierszeInwestycji(inw);
    const dop = dopasujWiersz(wiersze, { adres: r.adres, ulica: r.ulica, nrDomu: r.nrDomu, gmina: r.gmina, klient: r.klient });
    const fraza = normalizuj(d.szukaj || '');
    const wszystkie = fraza ? wiersze.filter((w) => normalizuj(w.adres + ' ' + w.klient).indexOf(fraza) >= 0).slice(0, 30) : [];
    return { kandydaci: dop.kandydaci, pewny: dop.wiersz, wyniki: wszystkie };
  },
  'rozliczenie.hurtem': rozliczenieHurtem,
  'zestawienie.dane': daneZestawienia,

  'varmero.odswiez': (u) => synchronizujStatusy(u.email),

  'inwestycje.lista': async () => (await wczytajTabele('inwestycje')).map(publicznaInwestycja),
  'inwestycje.karty': (u, d) => kartyArkusza(d.url),
  'inwestycje.struktura': (u, d) => strukturaKarty(idArkuszaZLinku(d.url), d.karta),
  'inwestycje.zapisz': (u, d) => zapiszInwestycje(u, d),
  'inwestycje.przygotujKolumne': async (u, d) => {
    const inw = await znajdzRekord('inwestycje', d.id);
    if (!inw) throw new BladAplikacji('Nie ma takiej inwestycji.', 'zle_dane');
    if (d.potwierdzam !== true) throw new BladAplikacji('Ta zmiana w tabeli inwestycji wymaga potwierdzenia.', 'zle_dane');
    const w = await przygotujKolumneProtokolu(inw);
    await zapiszHistorie(u.email, 'przygotowanie kolumny protokołu', inw.id, 'ok', w);
    return w;
  },

  'instalatorzy.lista': async () => (await wczytajTabele('instalatorzy')).map(publicznyInstalator),
  'instalatorzy.zapisz': (u, d) => zapiszInstalatora(u, d),

  'ustawienia.pobierz': async () => {
    const o = {};
    for (const k of USTAWIENIA_JAWNE) o[k] = await ustawienie(k);
    for (const k of USTAWIENIA_TAJNE) o[k] = (await czyUstawione(k)) ? UKRYTE : '';
    o.VARMERO_EMAIL = await ustawienie('VARMERO_EMAIL');   // login nie jest tajny, hasło tak
    o.wlasciciel = wlasciciel();
    o.konfiguracja = await stanKonfiguracji();
    return o;
  },
  'ustawienia.zapisz': async (u, d) => {
    const zmienione = [];
    for (const k of Object.keys(d || {})) {
      if (![...USTAWIENIA_JAWNE, ...USTAWIENIA_TAJNE].includes(k)) continue;
      if (USTAWIENIA_TAJNE.includes(k) && (d[k] === UKRYTE || d[k] === undefined)) continue;   // bez zmiany
      let wartosc = d[k] == null ? '' : String(d[k]).trim();
      if (k === 'FOLDER_ID' && wartosc) {
        wartosc = idZLinkuGoogle(wartosc);
        if (!wartosc) throw new BladAplikacji('To nie wygląda na link do folderu na Dysku Google.', 'zle_dane');
        if (!(await czyFolder(wartosc))) throw new BladAplikacji('Nie widzę tego folderu na Dysku albo Twoje konto nie ma do niego dostępu.', 'zle_dane');
      }
      await zapiszUstawienie(k, wartosc);
      zmienione.push(k);
    }
    if (zmienione.includes('VARMERO_EMAIL') || zmienione.includes('VARMERO_PASSWORD')) await zapomnijTokenVarmero();
    await zapiszHistorie(u.email, 'zmiana ustawień', '', 'ok', { pola: zmienione });   // bez wartości – mogą być tajne
    return { zmienione };
  },
  'ustawienia.testVarmero': async () => {
    await zapomnijTokenVarmero();
    const l = await listaZlecenVarmero({ TaskTypeKey: 'tt_start' }, 1);
    return { ok: true, zlecenStartowych: l.razem };
  },

  'uzytkownicy.lista': async () => ({
    wlasciciel: wlasciciel(),
    lista: (await wczytajTabele('uzytkownicy')).map((x) => ({ email: x.email, rola: x.rola, aktywny: x.aktywny !== 'nie', imie: x.imie || '', dodano: x.dodano, firmowe: kontoFirmowe(x.email) }))
  }),
  'uzytkownicy.zapisz': async (u, d) => {
    const email = String(d.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email)) throw new BladAplikacji('Nieprawidłowy adres e-mail.', 'zle_dane');
    return zBlokada(async () => {
      const ist = await znajdzRekord('uzytkownicy', email);
      const r = await zapiszRekord('uzytkownicy', {
        email, rola: d.rola === 'admin' ? 'admin' : 'pracownik', aktywny: d.aktywny === false ? 'nie' : 'tak',
        imie: String(d.imie || (ist && ist.imie) || '').slice(0, 100), dodano: ist ? ist.dodano : terazISO(), dodal: ist ? ist.dodal : u.email
      }, u.email);
      await zapiszHistorie(u.email, 'użytkownik', email, 'ok', { rola: r.rola, aktywny: r.aktywny });
      return { email };
    });
  },
  'uzytkownicy.usun': (u, d) => zBlokada(async () => {
    const ok = await usunRekord('uzytkownicy', String(d.email || '').toLowerCase());
    await zapiszHistorie(u.email, 'usunięcie użytkownika', d.email, ok ? 'ok' : 'brak');
    return { usunieto: ok };
  }),
  historia: (u, d) => ostatniaHistoria(d.ile || 300)
};

async function zapiszInwestycje(u, d) {
  if (!String(d.nazwa || '').trim()) throw new BladAplikacji('Podaj nazwę inwestycji.', 'zle_dane');
  const gminy = Array.isArray(d.gminy) ? d.gminy : listaZTekstu(d.gminy);
  if (!gminy.length) throw new BladAplikacji('Podaj co najmniej jedną gminę (tak jak jest zapisana w Varmero).', 'zle_dane');
  const arkuszId = d.arkuszUrl ? idArkuszaZLinku(d.arkuszUrl) : '';
  if (d.arkuszUrl && !arkuszId) throw new BladAplikacji('Link do arkusza Google jest nieprawidłowy.', 'zle_dane');
  ['kolKlient', 'kolAdres', 'kolGmina', 'kolProtokol'].forEach((k) => {
    if (d[k] && !numerKolumny(d[k])) throw new BladAplikacji('Nieprawidłowa kolumna: ' + d[k], 'zle_dane');
  });
  if (arkuszId && (!d.karta || !d.kolKlient || !d.kolAdres || !d.kolProtokol)) {
    throw new BladAplikacji('Dla arkusza wskaż kartę oraz kolumny: klient, adres i kolumnę na informację o protokole.', 'zle_dane');
  }
  let nazwaArkusza = '';
  if (arkuszId) {
    const m = await metaArkusza(arkuszId);   // sprawdza dostęp konta pracownika
    nazwaArkusza = m.nazwa;
    if (!m.karty.some((k) => k.nazwa === d.karta)) throw new BladAplikacji('W arkuszu nie ma karty „' + d.karta + '”.', 'zle_dane');
  }
  const folderId = d.folderUrl ? idZLinkuGoogle(d.folderUrl) : (d.folderId || '');
  if (d.folderUrl && !folderId) throw new BladAplikacji('Link do folderu na Dysku jest nieprawidłowy.', 'zle_dane');
  if (folderId && !(await czyFolder(folderId))) throw new BladAplikacji('Brak dostępu do wskazanego folderu na protokoły.', 'zle_dane');
  return zBlokada(async () => {
    const istniejacy = d.id ? await znajdzRekord('inwestycje', d.id) : null;
    const nazwy = (await wczytajTabele('inwestycje')).filter((i) => i.id !== d.id && normalizuj(i.nazwa) === normalizuj(d.nazwa));
    if (nazwy.length) throw new BladAplikacji('Inwestycja o tej nazwie już istnieje.', 'zle_dane');
    const r = await zapiszRekord('inwestycje', {
      id: istniejacy ? istniejacy.id : nowyId('I'), nazwa: String(d.nazwa).trim(), gminy: gminy.join(', '),
      arkuszId, arkuszUrl: arkuszId ? 'https://docs.google.com/spreadsheets/d/' + arkuszId + '/edit' : '', arkuszNazwa: nazwaArkusza,
      karta: d.karta || '', wierszNaglowka: String(d.wierszNaglowka || ''), pierwszyWiersz: String(d.pierwszyWiersz || ''),
      kolKlient: String(d.kolKlient || '').toUpperCase(), kolAdres: String(d.kolAdres || '').toUpperCase(),
      kolGmina: String(d.kolGmina || '').toUpperCase(), kolProtokol: String(d.kolProtokol || '').toUpperCase(),
      folderId, aktywna: d.aktywna === false ? 'nie' : 'tak', uwagi: String(d.uwagi || '').slice(0, 500)
    }, u.email, { oczekiwanaWersja: istniejacy ? d.wersja : null });
    // przypisz do inwestycji wpisy z pasujących gmin, które jeszcze nie mają inwestycji
    const wszystkieInw = await wczytajTabele('inwestycje');
    const doPrzypisania = (await wczytajTabele('uruchomienia')).filter((x) => !x.inwestycjaId && inwestycjaDlaGminy(x.gmina, wszystkieInw) === r.id)
      .map((x) => ({ id: x.id, inwestycjaId: r.id }));
    await zapiszRekordyHurtem('uruchomienia', doPrzypisania, u.email);
    await zapiszHistorie(u.email, istniejacy ? 'zmiana inwestycji' : 'nowa inwestycja', r.id, 'ok', { nazwa: r.nazwa, gminy: r.gminy, arkusz: nazwaArkusza, karta: r.karta, przypisano: doPrzypisania.length });
    const wynik = publicznaInwestycja(r);
    wynik.przypisanoWpisow = doPrzypisania.length;
    return wynik;
  });
}

function zapiszInstalatora(u, d) {
  if (!String(d.nazwisko || '').trim()) throw new BladAplikacji('Podaj nazwisko instalatora.', 'zle_dane');
  return zBlokada(async () => {
    const ist = d.id ? await znajdzRekord('instalatorzy', d.id) : null;
    const r = await zapiszRekord('instalatorzy', {
      id: ist ? ist.id : nowyId('T'), imie: String(d.imie || '').trim(), nazwisko: String(d.nazwisko).trim(),
      firma: String(d.firma || '').trim(), podwykonawca: d.podwykonawca ? 'tak' : 'nie', telefon: String(d.telefon || '').trim(),
      aliasy: String(d.aliasy || '').trim(), aktywny: d.aktywny === false ? 'nie' : 'tak'
    }, u.email, { oczekiwanaWersja: ist ? d.wersja : null });
    await zapiszHistorie(u.email, ist ? 'zmiana instalatora' : 'nowy instalator', r.id, 'ok', { nazwisko: r.nazwisko, podwykonawca: r.podwykonawca, aktywny: r.aktywny });
    return publicznyInstalator(r);
  });
}

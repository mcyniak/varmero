/**
 * Tabele montażowe inwestycji (Google Sheets) – odczyt struktury, dopasowanie wiersza, zapis odbioru.
 * Wszystko tokenem zalogowanego pracownika (jego prawo edycji tabeli).
 *
 * Zasady bezpieczeństwa zapisu:
 *  - aplikacja pisze WYŁĄCZNIE do jednej komórki w kolumnie „protokół Varmero” danego wiersza,
 *  - nie pisze, gdy w komórce jest formuła albo tekst, którego nie wpisała aplikacja,
 *  - nie pisze pod formułą tablicową w nagłówku (rozlane wyniki zamieniłyby się w #REF!),
 *  - nie zmienia formatowania (zapis wartości RAW jednej komórki), nie wstawia wierszy ani kolumn,
 *  - tuż przed zapisem sprawdza adres w wierszu, a po zapisie czyta komórkę ponownie.
 */
import { BladAplikacji, literaKolumny, numerKolumny, zgodnoscAdresow, zgodnoscOsob, dataPL } from './narzedzia.js';
import { metaArkusza, wartosci, zapiszKomorke, zakresKarty } from './google.js';

const WZOR_WPISU_ODBIORU = /^[A-Za-zÀ-žĄĆĘŁŃÓŚŹŻąćęłńóśźż .'\-]+ – \d{2}\.\d{2}\.\d{4}$/;

export function idArkuszaZLinku(url) {
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(String(url || ''));
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{25,}$/.test(String(url || '').trim()) ? String(url).trim() : '';
}

const komorka = (dane, w, k) => { const x = ((dane[w] || [])[k]); return x == null ? '' : String(x); };
const czyFormula = (x) => typeof x === 'string' && x.charAt(0) === '=';

/** Lista kart arkusza (do formularza „Dodaj inwestycję”). */
export async function kartyArkusza(url) {
  const id = idArkuszaZLinku(url);
  if (!id) throw new BladAplikacji('To nie wygląda na link do arkusza Google.', 'zle_dane');
  const m = await metaArkusza(id);
  return { arkuszId: id, nazwa: m.nazwa, url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit', karty: m.karty };
}

export const WZORCE_NAGLOWKOW = {
  kolKlient: /imi[eę]\s*i\s*nazwisko|nazwisko\s*i\s*imi|^klient$|beneficjent$/i,
  kolAdres: /^adres(\s+(inwestycji|instalacji|montażu))?$/i,
  kolGmina: /^gmina$/i,
  kolProtokol: /varmero|protok[oó]ł\s*(pierwszego\s*)?uruchomienia\s*varmero/i
};

/**
 * Struktura karty: wiersz nagłówka, pierwszy wiersz danych, kolumny i propozycja przypisania.
 * Przeszukuje 6 pierwszych wierszy – nagłówek to wiersz z „Imię i Nazwisko” i „Adres”.
 */
export async function strukturaKarty(arkuszId, nazwaKarty) {
  const meta = await metaArkusza(arkuszId);
  if (!meta.karty.some((k) => k.nazwa === nazwaKarty)) throw new BladAplikacji('W arkuszu nie ma karty „' + nazwaKarty + '”.', 'zle_dane');
  const [dane] = await wartosci(arkuszId, [zakresKarty(nazwaKarty)]);
  const lw = dane.length;
  const lk = Math.max(1, ...dane.map((w) => w.length));
  const gora = [];
  for (let i = 0; i < Math.min(6, Math.max(lw, 1)); i++) gora.push(Array.from({ length: lk }, (_, j) => komorka(dane, i, j)));
  let wNag = 0, najlepszy = -1;
  gora.forEach((w, i) => {
    const ile = w.filter((x) => WZORCE_NAGLOWKOW.kolKlient.test(x.trim()) || WZORCE_NAGLOWKOW.kolAdres.test(x.trim())).length;
    if (ile > najlepszy) { najlepszy = ile; wNag = i; }
  });
  const nag = gora[wNag].map((x) => x.replace(/\s+/g, ' ').trim());
  const prop = {};
  Object.keys(WZORCE_NAGLOWKOW).forEach((k) => {
    for (let i = 0; i < nag.length; i++) if (WZORCE_NAGLOWKOW[k].test(nag[i])) { prop[k] = literaKolumny(i + 1); break; }
  });
  // pierwszy wiersz danych: pierwszy po nagłówku, w którym są i nazwisko, i adres
  let pierwszy = wNag + 2;
  if (prop.kolKlient && prop.kolAdres && lw > wNag + 1) {
    const ile = Math.min(10, lw - wNag - 1);
    const kk = numerKolumny(prop.kolKlient) - 1, ka = numerKolumny(prop.kolAdres) - 1;
    for (let r = 0; r < ile; r++) {
      const w = wNag + 1 + r;
      if (komorka(dane, w, kk).trim() && /\d/.test(komorka(dane, w, ka))) { pierwszy = w + 1; break; }
    }
  }
  let formula = false;
  if (prop.kolProtokol) {
    const [f] = await wartosci(arkuszId, [zakresKarty(nazwaKarty, prop.kolProtokol + (wNag + 1))], 'FORMULA');
    formula = czyFormula(f[0] && f[0][0]);
  }
  return {
    karta: nazwaKarty, wierszNaglowka: wNag + 1, pierwszyWiersz: pierwszy, ostatniWiersz: lw,
    kolumny: nag.map((n, i) => ({ litera: literaKolumny(i + 1), naglowek: n })).filter((k) => k.naglowek),
    propozycja: prop,
    pierwszaWolnaKolumna: literaKolumny(lk + 1),
    kolumnaProtokoluMaFormule: formula
  };
}

function sprawdzInwestycje(inw) {
  if (!inw.arkuszId || !inw.karta) throw new BladAplikacji('Inwestycja „' + inw.nazwa + '” nie ma przypisanego arkusza.', 'brak_konfiguracji');
}

const bledyKarty = (inw) => ({ zakres: 'W arkuszu inwestycji „' + inw.nazwa + '” nie ma karty „' + inw.karta + '” (zmieniona nazwa?). Popraw inwestycję.' });

/** Wiersze karty (numer, nazwisko, adres, gmina, wpis protokołu) – do dopasowania i zestawień. */
export async function wierszeInwestycji(inw) {
  sprawdzInwestycje(inw);
  const od = parseInt(inw.pierwszyWiersz, 10) || 2;
  const litery = [inw.kolKlient, inw.kolAdres, inw.kolGmina, inw.kolProtokol];
  const zakresy = [], gdzie = [];
  litery.forEach((l, i) => {
    if (numerKolumny(l)) { gdzie[i] = zakresy.length; zakresy.push(zakresKarty(inw.karta, `${l}${od}:${l}`)); } else gdzie[i] = -1;
  });
  const dane = await wartosci(inw.arkuszId, zakresy, 'FORMATTED_VALUE', bledyKarty(inw));
  const kol = (i) => (gdzie[i] < 0 ? [] : dane[gdzie[i]].map((w) => String(w[0] == null ? '' : w[0]).trim()));
  const kl = kol(0), ad = kol(1), gm = kol(2), pr = kol(3);
  const n = Math.max(kl.length, ad.length, gm.length, pr.length);
  const wynik = [];
  for (let i = 0; i < n; i++) {
    if (!kl[i] && !ad[i]) continue;
    wynik.push({ wiersz: od + i, klient: kl[i] || '', adres: ad[i] || '', gmina: gm[i] || '', wpis: pr[i] || '' });
  }
  return wynik;
}

/** Kandydaci wierszy dla uruchomienia (adres musi się zgadzać numerem domu; nazwisko podbija wynik). */
export function dopasujWiersz(wiersze, cel) {
  const adresy = [cel.adres, [cel.ulica, cel.nrDomu].join(' '), [cel.gmina, cel.ulica, cel.nrDomu].join(' '), cel.adresArkusza]
    .filter((x) => x && (/\d/.test(x) || /\bbn\b/i.test(x)));   // „bn” = bez numeru
  const lista = wiersze.map((w) => {
    let a = 0;
    adresy.forEach((x) => { a = Math.max(a, zgodnoscAdresow(w.adres, x)); });
    const o = cel.klient ? zgodnoscOsob(w.klient, cel.klient) : 0;
    return { wiersz: w.wiersz, adres: w.adres, klient: w.klient, wpis: w.wpis, zgodnoscAdresu: a, zgodnoscKlienta: o, wynik: Math.round((0.7 * a + 0.3 * o) * 100) / 100 };
  }).filter((x) => x.zgodnoscAdresu >= 0.5)
    .sort((x, y) => y.wynik - x.wynik);
  // Pewny wybór: dokładnie JEDEN wiersz z tym samym adresem. Gdy ten sam adres jest w kilku wierszach
  // (np. dwie pompy), rozstrzyga nazwisko – a jeśli i ono nie rozstrzyga, wybiera człowiek.
  let pewny = null;
  const dokladne = lista.filter((x) => x.zgodnoscAdresu >= 0.99);
  if (dokladne.length === 1) pewny = dokladne[0].wiersz;
  else if (dokladne.length > 1 && cel.klient) {
    const poOsobie = dokladne.filter((x) => x.zgodnoscKlienta >= 0.5);
    if (poOsobie.length === 1) pewny = poOsobie[0].wiersz;
  }
  return { kandydaci: lista.slice(0, 6), wiersz: pewny };
}

export function tekstOdbioru(nazwiskoInstalatora, dataISO) {
  return String(nazwiskoInstalatora || '').trim() + ' – ' + dataPL(dataISO);
}

/**
 * Zapis „Nazwisko – dd.mm.rrrr” w kolumnie protokołu. Zwraca { status, komorka, poprzednio }.
 * status: 'zapisano' | 'bez_zmian' | 'zajete' (cudzy wpis / formuła – nic nie zmieniono).
 */
export async function zapiszOdbiorWArkuszu(inw, wiersz, tekst, opcje = {}) {
  sprawdzInwestycje(inw);
  const nrKol = numerKolumny(inw.kolProtokol);
  if (!nrKol) throw new BladAplikacji('Inwestycja „' + inw.nazwa + '” nie ma ustawionej kolumny na informację o protokole.', 'brak_konfiguracji');
  wiersz = parseInt(wiersz, 10);
  const gora = parseInt(inw.pierwszyWiersz, 10) || 2;
  if (!(wiersz >= gora)) throw new BladAplikacji('Nieprawidłowy numer wiersza w tabeli inwestycji.', 'zle_dane');
  const L = literaKolumny(nrKol);
  const adresKomorki = L + wiersz;

  const [formuly] = await wartosci(inw.arkuszId, [zakresKarty(inw.karta, `${L}1:${L}${wiersz}`)], 'FORMULA', bledyKarty(inw));
  const formulaW = (r) => { const x = (formuly[r - 1] || [])[0]; return czyFormula(x) ? x : ''; };
  if (formulaW(wiersz)) return { status: 'zajete', komorka: adresKomorki, poprzednio: '(formuła)', powod: 'W komórce ' + adresKomorki + ' jest formuła – nie nadpisuję.' };
  // Formuła tablicowa wyżej w kolumnie (np. VSTACK/MAP poprzedniej wersji w nagłówku) „rozlewa” wyniki na
  // komórki poniżej – wpisanie wartości zepsułoby ją (#REF!). Wtedy nic nie zapisujemy.
  for (let r = 1; r <= Math.max(1, Math.min(gora, wiersz) - 1); r++) {
    if (formulaW(r)) {
      return { status: 'zajete', komorka: adresKomorki, poprzednio: '(formuła w nagłówku)', powod: 'Kolumna ' + L + ' jest wypełniana formułą poprzedniej wersji (w nagłówku). Administrator musi ją najpierw przygotować: Inwestycje → Edytuj → „Przygotuj kolumnę protokołu”. Nic nie zapisano.' };
    }
  }
  const [kom, adr] = await wartosci(inw.arkuszId, [zakresKarty(inw.karta, adresKomorki), zakresKarty(inw.karta, inw.kolAdres + wiersz)]);
  const obecny = komorka(kom, 0, 0).trim();
  if (obecny === tekst) return { status: 'bez_zmian', komorka: adresKomorki, poprzednio: obecny };
  if (obecny && !(opcje.nadpiszWpisAplikacji && WZOR_WPISU_ODBIORU.test(obecny))) {
    return { status: 'zajete', komorka: adresKomorki, poprzednio: obecny, powod: 'W komórce ' + adresKomorki + ' jest już wpis „' + obecny + '” – nie nadpisuję.' };
  }
  // ostatnia kontrola tożsamości wiersza tuż przed zapisem (ktoś mógł wstawić wiersz)
  if (opcje.oczekiwanyAdres) {
    const adresTeraz = komorka(adr, 0, 0).trim();
    if (adresTeraz !== opcje.oczekiwanyAdres) {
      return { status: 'zajete', komorka: adresKomorki, poprzednio: obecny, powod: 'Wiersz ' + wiersz + ' zmienił się (adres „' + adresTeraz + '”) – nic nie zapisano, spróbuj ponownie.' };
    }
  }
  await zapiszKomorke(inw.arkuszId, zakresKarty(inw.karta, adresKomorki), tekst);
  const [po] = await wartosci(inw.arkuszId, [zakresKarty(inw.karta, adresKomorki)]);
  const poZapisie = komorka(po, 0, 0).trim();
  if (poZapisie !== tekst) throw new BladAplikacji('Zapis w tabeli inwestycji nie powiódł się (komórka ' + adresKomorki + ' zawiera „' + poZapisie + '”).', 'arkusz');
  return { status: 'zapisano', komorka: adresKomorki, poprzednio: obecny };
}

/**
 * Przygotowanie kolumny protokołu (czynność administratora, za zgodą):
 * gdy w nagłówku jest formuła poprzedniej wersji (VSTACK/MAP z karty „Odbiory Varmero”),
 * zastępuje ją zwykłym nagłówkiem, żeby aplikacja mogła wpisywać wartości.
 */
export async function przygotujKolumneProtokolu(inw) {
  sprawdzInwestycje(inw);
  const nrKol = numerKolumny(inw.kolProtokol);
  if (!nrKol) throw new BladAplikacji('Inwestycja nie ma ustawionej kolumny protokołu.', 'zle_dane');
  const adres = literaKolumny(nrKol) + (parseInt(inw.wierszNaglowka, 10) || 1);
  const [f] = await wartosci(inw.arkuszId, [zakresKarty(inw.karta, adres)], 'FORMULA', bledyKarty(inw));
  const formula = komorka(f, 0, 0);
  if (!czyFormula(formula)) {
    const [w] = await wartosci(inw.arkuszId, [zakresKarty(inw.karta, adres)]);
    return { zmieniono: false, naglowek: komorka(w, 0, 0) };
  }
  const m = /"([^"]*varmero[^"]*)"/i.exec(formula);
  const naglowek = m ? m[1] : 'Varmero · instalator i odbiór';
  await zapiszKomorke(inw.arkuszId, zakresKarty(inw.karta, adres), naglowek);
  return { zmieniono: true, naglowek, komorka: adres, poprzedniaFormula: formula.slice(0, 300) };
}

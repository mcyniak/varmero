// Dodaj protokół: pliki PDF -> odczyt i kontrola -> zlecenie Varmero -> odbiór -> (osobno) wysyłka do Varmero.
import { api } from './api.js';
import { h, wyczysc, ikona, komunikat, blad, znaczek, dataPL, dzisISO, base64ZBufora, sha256, potwierdz, odmiana, zl, KOLORY_STATUSOW } from './ui.js';
import { S, nazwaStatusu, wczytajRejestr, zaktualizujWpis, instalator } from './stan.js';
import { otworzPdf, pokazStrone } from './pdf.js';

const kolejka = [];          // zachowana między wejściami w sekcję (do odświeżenia strony)
let wybrana = null;
let trwaAnaliza = false;

const KONTROLA_RECZNA = [
  'W pliku są wszystkie strony protokołu (dane, konfiguracja, listy kontrolne, uwagi z podpisami, ankieta zgód).',
  'Wpisane imię i nazwisko, adres instalacji oraz telefon lub e-mail klienta.',
  'Zaznaczony typ jednostki zewnętrznej i wewnętrznej, wpisane numery seryjne zgodne ze zleceniem Varmero.',
  'Listy kontrolne wypełnione (Tak / Nie przy każdym pytaniu, które dotyczy instalacji).',
  'Wpisana data przekazania „Z dniem …” i zaznaczone „Tak” przy przekazaniu do eksploatacji.',
  'Jest podpis użytkownika instalacji i podpis instalatora (firmy serwisowej).',
  'Jeśli pompa nie jest podłączona do Internetu – jest o tym informacja w „Dodatkowych uwagach”.'
];

export async function widok(el) {
  const wejscie = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, class: 'ukryty', onchange: (e) => { dodajPliki(e.target.files); e.target.value = ''; } });
  const strefa = h('div', {
    class: 'upuszczanie' + (kolejka.length ? ' kompaktowe' : ''), tabindex: 0, role: 'button',
    onclick: () => wejscie.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') wejscie.click(); },
    ondragover: (e) => { e.preventDefault(); strefa.classList.add('nad'); }, ondragleave: () => strefa.classList.remove('nad'),
    ondrop: (e) => { e.preventDefault(); strefa.classList.remove('nad'); dodajPliki(e.dataTransfer.files); }
  }, ikona('dodaj'), h('strong', {}, 'Przeciągnij tutaj skany protokołów (PDF)'), h('span', { class: 'opis-strefy' }, 'albo kliknij, żeby wybrać z komputera. Każdy plik = jeden adres.'), wejscie);

  const lista = h('ul', { class: 'lista-plikow' });
  const szczegoly = h('div', { class: 'szczegoly-protokolu' });
  const uklad = h('div', { class: 'kolejka' }, h('div', { class: 'karta' }, lista), szczegoly);

  el.append(
    h('div', { class: 'strona-naglowek' }, h('div', {}, h('h2', {}, 'Dodaj protokół'),
      h('p', {}, 'Aplikacja odczyta skan, znajdzie zlecenie w Varmero i sprawdzi protokół. Ty sprawdzasz dane, wskazujesz instalatora i datę odbioru.'))),
    strefa, uklad);

  function rysujListe() {
    strefa.classList.toggle('kompaktowe', kolejka.length > 0);
    uklad.classList.toggle('ukryty', kolejka.length === 0);
    wyczysc(lista, kolejka.map((p) => h('li', { class: p === wybrana ? 'wybrany' : '', onclick: () => { wybrana = p; rysujListe(); rysujSzczegoly(); } },
      h('div', { class: 'opis' }, h('span', { class: 'nazwa', title: p.nazwa }, p.nazwa), opisStanu(p)))));
  }

  function opisStanu(p) {
    const m = {
      czeka: ['', 'W kolejce'], czyta: ['pracuje', 'Odczytuję i sprawdzam…'], blad: ['blad', 'Błąd: ' + (p.blad || '')],
      gotowe: p.zarejestrowano ? (p.wyslano ? ['ok', 'Wysłano do Varmero'] : ['ok', 'Odbiór zarejestrowany']) :
        (liczBledy(p) ? ['blad', odmiana(liczBledy(p), 'problem', 'problemy', 'problemów') + ' do wyjaśnienia'] : ['uwaga', 'Gotowy do sprawdzenia'])
    }[p.stan];
    return h('span', { class: 'stan ' + m[0] }, h('span', { class: 'kropka' }), m[1]);
  }

  async function dodajPliki(pliki) {
    for (const f of Array.from(pliki)) {
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { komunikat(`„${f.name}” to nie jest PDF – pomijam.`, 'blad'); continue; }
      if (f.size > 20 * 1024 * 1024) { komunikat(`„${f.name}” jest większy niż 20 MB – zeskanuj w niższej rozdzielczości.`, 'blad'); continue; }
      const bufor = await f.arrayBuffer();
      const hash = await sha256(bufor);
      if (kolejka.some((p) => p.hash === hash)) { komunikat(`„${f.name}” jest już na liście.`); continue; }
      const p = { nazwa: f.name, bufor, hash, stan: 'czeka', miniatury: [], formularz: {} };
      kolejka.push(p);
      if (!wybrana) wybrana = p;
      otworzPdf(bufor).then(async (pdf) => {
        p.pdf = pdf;
        for (let i = 1; i <= pdf.strony; i++) p.miniatury.push(await pdf.renderuj(i, 240));
        if (p === wybrana) rysujSzczegoly();
      }).catch(() => { p.bladPodgladu = 'Nie da się wyświetlić podglądu pliku.'; });
    }
    rysujListe(); rysujSzczegoly();
    przetwarzajKolejke();
  }

  async function przetwarzajKolejke() {
    if (trwaAnaliza) return;
    trwaAnaliza = true;
    try {
      let p;
      while ((p = kolejka.find((x) => x.stan === 'czeka'))) await analizuj(p, {});
    } finally { trwaAnaliza = false; }
  }

  async function analizuj(p, opcje) {
    p.stan = 'czyta'; rysujListe(); if (p === wybrana) rysujSzczegoly();
    try {
      const a = await api('protokol.analizuj', { nazwaPliku: p.nazwa, pdfBase64: base64ZBufora(p.bufor), ...opcje });
      p.analiza = a;
      p.wybranyTaskId = a.wybranyTaskId || (p.wybranyTaskId && a.kandydaci.some((k) => k.taskId === p.wybranyTaskId) ? p.wybranyTaskId : null);
      const d = a.dane || {}, pr = a.propozycja || {};
      const k = kandydat(p);
      p.formularz = {
        inwestycjaId: pr.inwestycjaId || p.formularz.inwestycjaId || '',
        instalatorId: pr.instalatorId || p.formularz.instalatorId || '',
        dataOtrzymania: p.formularz.dataOtrzymania || pr.dataOtrzymania || dzisISO(),
        dataUruchomienia: pr.dataUruchomienia || p.formularz.dataUruchomienia || '',
        klient: (k && k.klient) || d.klient || '',
        uwagi: p.formularz.uwagi || '',
        kontrola: p.formularz.kontrola || KONTROLA_RECZNA.map(() => false)
      };
      p.stan = 'gotowe';
    } catch (e) {
      p.stan = 'blad'; p.blad = e.message;
    }
    rysujListe(); if (p === wybrana) rysujSzczegoly();
  }

  const kandydat = (p) => p.analiza && p.analiza.kandydaci.find((k) => k.taskId === p.wybranyTaskId) || null;
  function problemy(p) {
    if (!p.analiza) return [];
    const k = kandydat(p);
    const lista = p.analiza.problemyDokumentu.concat(k ? k.problemy : []);
    if (!p.analiza.odczyt) {
      const kontrola = p.formularz.kontrola || [];
      KONTROLA_RECZNA.forEach((t, i) => { if (!kontrola[i]) lista.push({ poziom: 'blad', tekst: 'Kontrola ręczna – nie potwierdzono: ' + t }); });
    }
    if (!k) lista.push({ poziom: 'blad', tekst: 'Nie wybrano zlecenia Varmero.' });
    return lista;
  }
  const liczBledy = (p) => problemy(p).filter((x) => x.poziom === 'blad').length;

  /* ---------- szczegóły wybranego pliku ---------- */
  function rysujSzczegoly() {
    const p = wybrana;
    if (!p) return wyczysc(szczegoly);
    if (p.stan === 'czeka' || p.stan === 'czyta') {
      return wyczysc(szczegoly, h('div', { class: 'karta' }, h('div', { class: 'pusto' }, h('div', { class: 'krecek' }),
        h('p', {}, p.stan === 'czeka' ? 'Plik czeka w kolejce…' : 'Odczytuję skan i szukam zlecenia w Varmero… (zwykle 10–40 sekund)')), miniatury(p)));
    }
    if (p.stan === 'blad') {
      return wyczysc(szczegoly, h('div', { class: 'karta' }, h('div', { class: 'karta-tresc' },
        h('div', { class: 'wynik blad' }, p.blad),
        h('div', { class: 'wiersz-akcji', style: { marginTop: '12px' } },
          h('button', { class: 'przycisk drugi', onclick: () => analizuj(p, {}) }, 'Spróbuj ponownie'),
          h('button', { class: 'przycisk duch', onclick: () => usun(p) }, 'Usuń z listy')))));
    }
    const a = p.analiza, k = kandydat(p), lista = problemy(p);
    const bledy = lista.filter((x) => x.poziom === 'blad'), sprawdz = lista.filter((x) => x.poziom === 'sprawdz');
    wyczysc(szczegoly,
      podsumowanie(p, bledy, sprawdz),
      miniatury(p),
      kartaZlecenia(p, a, k),
      kartaProblemow(p, lista),
      k ? kartaPorownania(p, a, k) : null,
      kartaOdbioru(p, a, k, bledy),
      p.zarejestrowano ? kartaWysylki(p, k, bledy) : null);
  }

  function podsumowanie(p, bledy, sprawdz) {
    const a = p.analiza;
    const oi = a.odczytInfo || {};
    const zrodlo = a.odczyt ? `Odczyt skanu: ${oi.model || ''}${oi.kosztUSD != null ? ' · koszt ok. ' + zl(Math.max(0.01, oi.kosztUSD * 4)) : ''}` :
      (oi.blad ? 'Odczyt skanu nie powiódł się: ' + oi.blad : 'Odczyt skanu wyłączony – kontrola ręczna.');
    const klasa = bledy.length ? 'blad' : sprawdz.length ? 'uwaga' : 'ok';
    const tytul = bledy.length ? odmiana(bledy.length, 'problem wymaga', 'problemy wymagają', 'problemów wymaga') + ' uwagi' :
      sprawdz.length ? `Do sprawdzenia: ${sprawdz.length}` : 'Protokół wygląda na kompletny';
    return h('div', { class: 'podsumowanie-kontroli ' + klasa }, ikona(bledy.length ? 'blad' : sprawdz.length ? 'uwaga' : 'ok'),
      h('div', { style: { flex: 1 } }, tytul, h('small', {}, p.nazwa + ' · ' + zrodlo)),
      h('div', { class: 'wiersz-akcji' },
        a.odczyt || (a.odczytInfo && !a.odczytInfo.wylaczony) ? h('button', { class: 'przycisk drugi maly', title: 'Ponowny odczyt dokładniejszym (droższym) modelem', onclick: () => analizuj(p, { dokladnie: true }) }, 'Przeczytaj dokładniej') : null,
        h('button', { class: 'przycisk duch maly', onclick: () => usun(p) }, 'Usuń z listy')));
  }

  function miniatury(p) {
    if (p.bladPodgladu) return h('p', { class: 'drobny' }, p.bladPodgladu);
    if (!p.miniatury.length) return h('p', { class: 'drobny' }, 'Przygotowuję podgląd stron…');
    const strony = new Set(problemy(p).map((x) => x.strona).filter(Boolean));
    return h('div', { class: 'miniatury' }, p.miniatury.map((src, i) => h('button', {
      class: 'miniatura' + (strony.has(i + 1) ? ' ma-problem' : ''), onclick: () => p.pdf && pokazStrone(p.pdf, i + 1, p.nazwa), title: 'Powiększ stronę ' + (i + 1)
    }, h('img', { src, alt: 'Strona ' + (i + 1) }), 'Strona ' + (i + 1))));
  }

  function kartaZlecenia(p, a, k) {
    const reczny = h('input', { placeholder: 'np. U/2026/01/02/3', style: { width: '200px' } });
    const adresReczny = h('input', { placeholder: 'np. Dolna Wieś 32', style: { width: '220px' } });
    return h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Zlecenie w Varmero'),
        h('p', {}, k ? 'Wybrane zlecenie pierwszego uruchomienia – sprawdź, czy to ten adres.' : (a.powodBrakuWyboru || 'Wybierz zlecenie z listy.')))),
      h('div', { class: 'karta-tresc' },
        a.kandydaci.length ? h('div', { class: 'kandydaci' }, a.kandydaci.map((x) => {
          const zabl = x.typ !== 'tt_start';
          return h('label', { class: 'wybor' + (x.taskId === p.wybranyTaskId ? ' zaznaczony' : '') + (zabl ? ' zablokowany' : '') },
            h('input', { type: 'radio', name: 'zlecenie-' + p.hash, checked: x.taskId === p.wybranyTaskId, disabled: zabl, onchange: () => { p.wybranyTaskId = x.taskId; p.formularz.klient = x.klient || p.formularz.klient; rysujSzczegoly(); rysujListe(); } }),
            h('div', { class: 'kandydat-opis' },
              h('div', { class: 'glowny-tekst' }, [x.ulica, x.nrDomu].join(' ') + (x.gmina ? ', gm. ' + x.gmina : ''), ' ', znaczek(x.statusNazwa, KOLORY_STATUSOW[x.status])),
              h('div', { class: 'drugorzedny' }, `${x.nrZlecenia} · ${x.typ === 'tt_start' ? 'Pierwsze uruchomienie' : 'Naprawa / inne'} · ${x.klient || 'klient nieznany'} · ${x.model || ''} · box ${x.snWewn}`),
              h('div', { class: 'zgodnosci' },
                zg('numer boxa', x.ocena.zgodnosc.snWewn), zg('nr jedn. zewn.', x.ocena.zgodnosc.snZewn), zg('adres', x.ocena.zgodnosc.adres), zg('klient', x.ocena.zgodnosc.klient),
                x.ocena.mozna ? null : znaczek(x.ocena.powodBlokady, 'blad'),
                x.wRejestrze && x.wRejestrze.dataOtrzymania ? znaczek('odbiór zarejestrowany ' + dataPL(x.wRejestrze.dataOtrzymania), 'info') : null)));
        })) : h('div', { class: 'uwaga-ramka' }, 'Nie znalazłem w Varmero zlecenia pasującego do tego protokołu.'),
        h('details', { style: { marginTop: '12px' } }, h('summary', { class: 'drobny', style: { cursor: 'pointer' } }, 'Nie ma właściwego zlecenia? Szukaj po numerze zlecenia lub adresie'),
          h('div', { class: 'wiersz-akcji', style: { marginTop: '10px' } },
            h('label', { class: 'pole' }, h('span', {}, 'Numer zlecenia'), reczny),
            h('label', { class: 'pole' }, h('span', {}, 'Adres (z polskimi znakami)'), adresReczny),
            h('button', { class: 'przycisk drugi', style: { alignSelf: 'flex-end' }, onclick: () => analizuj(p, { nrZleceniaRecznie: reczny.value.trim(), adresRecznie: adresReczny.value.trim() }) }, 'Szukaj ponownie')))));
  }

  function zg(nazwa, w) {
    if (!w || w === 'brak') return null;
    const m = { tak: ['ok', '✓ '], prawie: ['uwaga', '≈ '], czesciowo: ['uwaga', '≈ '], nie: ['blad', '✗ '] }[w] || ['', ''];
    return znaczek(m[1] + nazwa, m[0]);
  }

  function kartaProblemow(p, lista) {
    const kolejnosc = { blad: 0, sprawdz: 1, ostrzezenie: 2 };
    const posort = lista.slice().sort((x, y) => kolejnosc[x.poziom] - kolejnosc[y.poziom]);
    return h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Kontrola protokołu'),
        h('p', {}, p.analiza.odczyt ? 'Wynik automatycznego odczytu skanu i porównania z Varmero. Kliknij „Strona”, żeby zobaczyć miejsce na skanie.' : 'Odczyt automatyczny niedostępny – potwierdź poniżej kontrolę ręczną.'))),
      h('div', { class: 'karta-tresc' },
        posort.length ? h('div', { class: 'problemy' }, posort.map((x) => h('div', { class: 'problem ' + x.poziom },
          ikona(x.poziom === 'blad' ? 'blad' : x.poziom === 'sprawdz' ? 'uwaga' : 'info'),
          h('span', { class: 'tekst' }, x.tekst),
          x.strona && p.pdf ? h('button', { onclick: () => pokazStrone(p.pdf, x.strona, p.nazwa) }, 'Strona ' + x.strona) : null)))
          : h('div', { class: 'wynik ok' }, 'Nie znaleziono braków.'),
        p.analiza.odczyt ? null : h('div', { style: { marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' } },
          h('div', { class: 'info-ramka' }, 'Kontrola ręczna: obejrzyj strony protokołu (miniatury powyżej) i zaznacz to, co sprawdziłeś. To Twoja ocena – aplikacja nie odczytała skanu.'),
          KONTROLA_RECZNA.map((t, i) => h('label', { class: 'potwierdzenie' },
            h('input', { type: 'checkbox', checked: !!p.formularz.kontrola[i], onchange: (e) => { p.formularz.kontrola[i] = e.target.checked; rysujSzczegoly(); rysujListe(); } }), t)))));
  }

  function kartaPorownania(p, a, k) {
    const d = a.dane || {};
    const wiersz = (nazwa, zProtokolu, zVarmero) => [h('div', { class: 'g' }, nazwa), h('div', {}, zProtokolu || '–'), h('div', {}, zVarmero || '–')];
    return h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('h3', {}, 'Protokół a dane w Varmero')),
      h('div', { class: 'porownanie' },
        h('div', { class: 'g' }, ''), h('div', { class: 'g' }, a.odczyt ? 'Na protokole (odczyt)' : 'Z nazwy pliku'), h('div', { class: 'g' }, 'W Varmero'),
        wiersz('Klient', d.klient, k.klient),
        wiersz('Adres', a.odczyt ? [d.kodPocztowy, d.miejscowosc, d.ulicaNr].filter(Boolean).join(' ') : a.plik.adres, [k.kodPocztowy, k.ulica, k.nrDomu].filter(Boolean).join(' ') + (k.gmina ? ', gm. ' + k.gmina : '')),
        wiersz('Model', d.model, k.model),
        wiersz('Nr seryjny boxa', d.snWewn, k.snWewn),
        wiersz('Nr jedn. zewnętrznej', (d.snZewn || []).join(', '), k.snZewn),
        wiersz('Data uruchomienia', d.dataUruchomieniaTekst, ''),
        wiersz('Internet', d.uwagiBrakInternetu ? 'uwaga o braku Internetu na protokole' : '', k.internet === 'tak' ? 'pompa wysyła dane' : k.internet === 'nie' ? 'brak danych z pompy' + (k.ostatniKontakt ? ' od ' + dataPL(k.ostatniKontakt) : '') : 'nie sprawdzono'),
        wiersz('Zgody (zdalny dostęp / monitoring)', a.odczyt ? `${d.zgodaZdalnyDostep} / ${d.zgodaMonitorowanie}` : '', k.zgody ? `${k.zgody.zdalnyDostep ? 'tak' : 'nie'} / ${k.zgody.monitorowanie ? 'tak' : 'nie'}` : ''),
        wiersz('Podpis instalatora', d.podpisSerwisu, '')));
  }

  function kartaOdbioru(p, a, k, bledy) {
    const f = p.formularz;
    const sprawdzPole = (nazwa) => problemy(p).some((x) => x.pole === nazwa && x.poziom !== 'ostrzezenie');
    const inst = h('select', { onchange: (e) => { f.instalatorId = e.target.value; } },
      h('option', { value: '' }, '– wybierz –'),
      S.instalatorzy.filter((i) => i.aktywny || i.id === f.instalatorId).map((i) => h('option', { value: i.id, selected: i.id === f.instalatorId }, `${i.nazwisko}${i.imie ? ' ' + i.imie : ''}${i.podwykonawca ? ' (podwykonawca)' : ''}`)));
    const inw = h('select', { onchange: (e) => { f.inwestycjaId = e.target.value; } },
      h('option', { value: '' }, '– wybierz –'),
      S.inwestycje.filter((i) => i.aktywna).map((i) => h('option', { value: i.id, selected: i.id === f.inwestycjaId }, i.nazwa)));
    const wynik = h('div');
    const przycisk = h('button', { class: 'przycisk glowny', disabled: !k, onclick: () => zarejestruj(p, przycisk, wynik) }, ikona('ok'), p.zarejestrowano ? 'Zarejestruj ponownie (zastąp)' : 'Zarejestruj odbiór protokołu');
    if (p.zarejestrowano) pokazWynikRejestracji(p, wynik);
    return h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, '1. Odbiór protokołu'),
        h('p', {}, 'Zapisuje PDF na Dysku, wpis w rejestrze i „Nazwisko – data” w tabeli inwestycji. Nie wysyła niczego do Varmero.'))),
      h('div', { class: 'karta-tresc' },
        h('div', { class: 'pola' },
          h('label', { class: 'pole' + (f.instalatorId ? '' : ' do-sprawdzenia') }, h('span', {}, 'Instalator (od kogo protokół)', a.propozycja.instalatorId ? h('span', { class: 'zrodlo' }, '· z podpisu') : null), inst),
          h('label', { class: 'pole' }, h('span', {}, 'Data otrzymania protokołu'), h('input', { type: 'date', value: f.dataOtrzymania, onchange: (e) => { f.dataOtrzymania = e.target.value; } })),
          h('label', { class: 'pole' + (sprawdzPole('dataUruchomienia') ? ' do-sprawdzenia' : '') }, h('span', {}, 'Data uruchomienia (z protokołu)'), h('input', { type: 'date', value: f.dataUruchomienia, onchange: (e) => { f.dataUruchomienia = e.target.value; } })),
          h('label', { class: 'pole' + (f.inwestycjaId ? '' : ' do-sprawdzenia') }, h('span', {}, 'Inwestycja'), inw),
          h('label', { class: 'pole' + (sprawdzPole('klient') ? ' do-sprawdzenia' : '') }, h('span', {}, 'Imię i nazwisko klienta'), h('input', { value: f.klient, onchange: (e) => { f.klient = e.target.value; } })),
          h('label', { class: 'pole szerokie' }, h('span', {}, 'Uwagi (wewnętrzne, trafią też do zestawienia)'), h('input', { value: f.uwagi, onchange: (e) => { f.uwagi = e.target.value; } }))),
        h('div', { class: 'wiersz-akcji', style: { marginTop: '16px' } }, przycisk,
          bledy.length ? h('span', { class: 'drobny' }, 'Protokół z błędami zostanie zarejestrowany jako „Wymaga poprawy”.') : null),
        wynik));
  }

  async function zarejestruj(p, przycisk, wynik) {
    const f = p.formularz, k = kandydat(p);
    if (!f.instalatorId) return komunikat('Wskaż instalatora, od którego jest protokół.', 'blad');
    if (!f.dataOtrzymania) return komunikat('Podaj datę otrzymania protokołu.', 'blad');
    if (!f.inwestycjaId && !(await potwierdz('Brak inwestycji', 'Nie wybrano inwestycji – odbiór nie zostanie zapisany w tabeli inwestycji. Kontynuować?', { tak: 'Zarejestruj bez tabeli' }))) return;
    przycisk.disabled = true;
    wyczysc(wynik, h('p', { class: 'drobny', style: { marginTop: '12px' } }, h('span', { class: 'krecek maly' }), ' Zapisuję…'));
    try {
      const w = await api('protokol.zarejestruj', {
        pdfBase64: base64ZBufora(p.bufor), taskId: k.taskId, nrZlecenia: k.nrZlecenia, inwestycjaId: f.inwestycjaId,
        instalatorId: f.instalatorId, dataOtrzymania: f.dataOtrzymania, dataUruchomienia: f.dataUruchomienia,
        klient: f.klient, model: k.model, internet: k.internet === 'nieznany' ? '' : k.internet, uwagi: f.uwagi,
        problemy: problemy(p), sprawdzonoRecznie: !p.analiza.odczyt && f.kontrola.every(Boolean),
        zastapPoprzedni: !!(p.zarejestrowano || (k.wRejestrze && k.wRejestrze.plikNazwa))
      });
      p.zarejestrowano = w;
      zaktualizujWpis(w.rekord);
      komunikat('Odbiór protokołu zarejestrowany.', 'ok');
      rysujListe(); rysujSzczegoly();
    } catch (e) {
      wyczysc(wynik, h('div', { class: 'wynik blad', style: { marginTop: '12px' } }, e.message));
      przycisk.disabled = false;
    }
  }

  function pokazWynikRejestracji(p, el) {
    const w = p.zarejestrowano, ar = w.arkusz || {};
    const linki = h('div', { class: 'drobny', style: { marginTop: '8px' } }, 'PDF zapisany: ', w.pdf.url && /^https:/.test(w.pdf.url) ? h('a', { href: w.pdf.url, target: '_blank', rel: 'noopener' }, w.pdf.nazwa) : w.pdf.nazwa);
    let ark;
    if (ar.status === 'zapisano' || ar.status === 'bez_zmian') ark = h('div', { class: 'wynik ok' }, `Tabela inwestycji: wpisano „${ar.tekst}” w komórce ${ar.komorka} (${ar.adres} – ${ar.klient}).`);
    else if (ar.status === 'do_wyboru') ark = wyborWiersza(p, ar);
    else if (ar.status === 'zajete') ark = h('div', { class: 'wynik uwaga' }, 'Tabela inwestycji: nic nie zmieniono. ' + (ar.powod || ''));
    else ark = h('div', { class: 'wynik uwaga' }, 'Tabela inwestycji: ' + (ar.powod || 'nie zapisano.'));
    wyczysc(el, h('div', { style: { marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('div', { class: 'wynik ok' }, `Odbiór zarejestrowany: ${w.rekord.adres} · ${w.rekord.instalator} · ${dataPL(w.rekord.dataOtrzymania)} · ${w.rekord.kompletnosc}`), ark, linki));
  }

  function wyborWiersza(p, ar) {
    const szukaj = h('input', { type: 'search', placeholder: 'Szukaj w tabeli (adres lub nazwisko)…', style: { height: '36px', padding: '0 10px', border: '1px solid var(--linia-mocna)', borderRadius: '8px', minWidth: '260px' } });
    const lista = h('div', { class: 'kandydaci', style: { marginTop: '8px' } });
    const pokaz = (wiersze) => wyczysc(lista, wiersze.length ? wiersze.map((x) => h('div', { class: 'wybor' },
      h('div', { class: 'kandydat-opis' }, h('div', { class: 'glowny-tekst' }, `Wiersz ${x.wiersz}: ${x.adres}`), h('div', { class: 'drugorzedny' }, x.klient + (x.wpis ? ` · w kolumnie protokołu: „${x.wpis}”` : ''))),
      h('button', { class: 'przycisk drugi maly', onclick: async () => {
        try {
          const w = await api('wpis.zapiszWTabeli', { id: p.zarejestrowano.rekord.id, wiersz: x.wiersz });
          p.zarejestrowano.arkusz = w;
          komunikat(w.status === 'zapisano' ? 'Zapisano w tabeli inwestycji.' : (w.powod || 'Nie zapisano.'), w.status === 'zapisano' ? 'ok' : '');
          rysujSzczegoly();
        } catch (e) { blad(e); }
      } }, 'To ten wiersz'))) : h('p', { class: 'drobny' }, 'Brak pasujących wierszy.'));
    pokaz(ar.kandydaci || []);
    szukaj.addEventListener('change', async () => {
      try { const w = await api('wpis.kandydaciWierszy', { id: p.zarejestrowano.rekord.id, szukaj: szukaj.value }); pokaz(szukaj.value ? w.wyniki : w.kandydaci); } catch (e) { blad(e); }
    });
    return h('div', { class: 'wynik uwaga' }, h('div', {}, 'Tabela inwestycji: ' + ar.powod), h('div', { style: { marginTop: '8px' } }, szukaj), lista);
  }

  function kartaWysylki(p, k, bledy) {
    const rek = p.zarejestrowano.rekord;
    const d = p.analiza.dane || {};
    const zgodaZ = (odp, obecna) => (odp === 'tak' ? true : odp === 'nie' ? false : !!obecna);
    const st = { notatka: S.notatka || 'brak uwag', notatkaWewn: S.notatkaWewn || 'brak uwag', monitorowanie: zgodaZ(d.zgodaMonitorowanie, k.zgody && k.zgody.monitorowanie), zdalny: zgodaZ(d.zgodaZdalnyDostep, k.zgody && k.zgody.zdalnyDostep), potw: false, mimo: false };
    const wynik = h('div');
    const przycisk = h('button', { class: 'przycisk zielony', disabled: true }, ikona('wyslij'), 'Wyślij do Varmero i oznacz „Uruchomiono poprawnie”');
    const odswiezPrzycisk = () => { przycisk.disabled = !st.potw || (rek.kompletnosc === 'braki' && !st.mimo) || !!p.wyslano; };
    przycisk.addEventListener('click', async () => {
      przycisk.disabled = true;
      wyczysc(wynik, h('p', { class: 'drobny', style: { marginTop: '12px' } }, h('span', { class: 'krecek maly' }), ' Wysyłam plik i zmieniam status w Varmero…'));
      try {
        const w = await api('protokol.wyslij', { id: rek.id, potwierdzam: true, wysylamMimoBrakow: st.mimo, notatka: st.notatka, notatkaWewn: st.notatkaWewn, zgodaMonitorowanie: st.monitorowanie, zgodaZdalnyDostep: st.zdalny });
        p.wyslano = w;
        await wczytajRejestr(true).catch(() => {}); // nowy status od razu w rejestrze i na pulpicie
        wyczysc(wynik, h('div', { class: 'wynik ' + (w.ok ? 'ok' : 'uwaga'), style: { marginTop: '12px' } }, w.komunikat, w.zgody && w.zgody.blad ? ' Zgody urządzenia nie zostały ustawione: ' + w.zgody.blad : ''));
        komunikat(w.komunikat, w.ok ? 'ok' : '');
        rysujListe();
      } catch (e) {
        wyczysc(wynik, h('div', { class: 'wynik blad', style: { marginTop: '12px' } }, e.message));
        odswiezPrzycisk();
      }
    });
    if (p.wyslano) wyczysc(wynik, h('div', { class: 'wynik ok', style: { marginTop: '12px' } }, p.wyslano.komunikat));
    const mozna = k.ocena.mozna;
    return h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, '2. Dodanie do portalu Varmero'),
        h('p', {}, `Zlecenie ${k.nrZlecenia} (${k.statusNazwa}). Aplikacja doda PDF, wpisze notatki i kliknie „Uruchomiono poprawnie” – tak jak w portalu.`))),
      h('div', { class: 'karta-tresc' },
        mozna ? h('div', {},
          h('div', { class: 'pola' },
            h('label', { class: 'pole' }, h('span', {}, 'Notatka'), h('input', { value: st.notatka, oninput: (e) => { st.notatka = e.target.value; } })),
            h('label', { class: 'pole' }, h('span', {}, 'Notatka wewnętrzna'), h('input', { value: st.notatkaWewn, oninput: (e) => { st.notatkaWewn = e.target.value; } }))),
          h('div', { class: 'wiersz-akcji', style: { margin: '12px 0' } },
            h('label', { class: 'potwierdzenie' }, h('input', { type: 'checkbox', checked: st.zdalny, onchange: (e) => { st.zdalny = e.target.checked; } }), 'Zgoda na zdalny dostęp (z ankiety)'),
            h('label', { class: 'potwierdzenie' }, h('input', { type: 'checkbox', checked: st.monitorowanie, onchange: (e) => { st.monitorowanie = e.target.checked; } }), 'Zgoda na zdalne monitorowanie (z ankiety)')),
          rek.kompletnosc === 'braki' ? h('label', { class: 'potwierdzenie ostrzegawcze', style: { marginBottom: '8px' } },
            h('input', { type: 'checkbox', onchange: (e) => { st.mimo = e.target.checked; odswiezPrzycisk(); } }),
            `Protokół ma ${odmiana(bledy.length, 'błąd', 'błędy', 'błędów')}. Sprawdziłem dokument i świadomie wysyłam go mimo to (OEM może go odrzucić).`) : null,
          h('label', { class: 'potwierdzenie', style: { marginBottom: '12px' } },
            h('input', { type: 'checkbox', onchange: (e) => { st.potw = e.target.checked; odswiezPrzycisk(); } }),
            `Sprawdziłem dane. Dodaj protokół do zlecenia ${k.nrZlecenia} (${k.adres}${k.gmina ? ', gm. ' + k.gmina : ''}) i oznacz w Varmero „Uruchomiono poprawnie”.`),
          przycisk) : h('div', { class: 'wynik uwaga' }, k.ocena.powodBlokady),
        wynik));
  }

  function usun(p) {
    const i = kolejka.indexOf(p);
    if (i >= 0) kolejka.splice(i, 1);
    if (p.pdf) p.pdf.zamknij();
    if (wybrana === p) wybrana = kolejka[0] || null;
    rysujListe(); rysujSzczegoly();
  }

  rysujListe(); rysujSzczegoly();
  przetwarzajKolejke();
}

// Rejestr uruchomień: wszystkie adresy z Varmero + odbiory, filtry, szczegóły i edycja wpisu.
import { api } from './api.js';
import { h, wyczysc, ikona, komunikat, blad, znaczek, dataPL, dataCzasPL, buforZBase64, potwierdz, KOLORY_ETAPOW, KOLORY_STATUSOW } from './ui.js';
import { S, wczytajRejestr, zaktualizujWpis, nazwaEtapu, nazwaStatusu, inwestycja, instalator } from './stan.js';
import { otworzPdf, pokazStrone } from './pdf.js';

export async function widok(el, { nawiguj }) {
  const parametry = new URLSearchParams(location.hash.split('?')[1] || '');
  const filtr = { szukaj: '', inwestycja: parametry.get('inwestycja') || '', etap: parametry.get('etap') || '', status: '', instalator: '', zrodlo: '' };
  let wpisy = await wczytajRejestr();
  let sortuj = { pole: 'statusZmiana', malejaco: true };

  const licznik = h('span', { class: 'drobny' });
  const tbody = h('tbody');
  const sel = (klucz, opcje, pusta) => h('select', { onchange: (e) => { filtr[klucz] = e.target.value; rysuj(); } },
    h('option', { value: '' }, pusta), opcje.map(([v, t]) => h('option', { value: v, selected: filtr[klucz] === v }, t)));

  el.append(
    h('div', { class: 'strona-naglowek' },
      h('div', {}, h('h2', {}, 'Rejestr uruchomień'), h('p', {}, 'Każde zlecenie pierwszego uruchomienia z Varmero, z odbiorem protokołu i etapem rozliczenia.')),
      h('div', { class: 'akcje' }, licznik)),
    h('div', { class: 'wyszukiwarka' },
      h('input', { type: 'search', placeholder: 'Szukaj: adres, klient, nr zlecenia, nr seryjny…', value: filtr.szukaj, oninput: (e) => { filtr.szukaj = e.target.value; rysuj(); } }),
      sel('inwestycja', [['brak', '(bez inwestycji)'], ...S.inwestycje.map((i) => [i.id, i.nazwa])], 'Wszystkie inwestycje'),
      sel('etap', S.etapy.map((e) => [e.klucz, e.nazwa]), 'Wszystkie etapy'),
      sel('status', Object.entries(S.statusy), 'Każdy status Varmero'),
      sel('instalator', [['brak', '(nieprzypisany)'], ...S.instalatorzy.map((i) => [i.id, i.nazwisko + (i.podwykonawca ? ' (podwyk.)' : '')])], 'Każdy instalator'),
      sel('zrodlo', [['aplikacja', 'dodane przez aplikację'], ['poza aplikacją', 'dodane poza aplikacją']], 'Każde źródło')),
    h('div', { class: 'karta' }, h('div', { class: 'tabela-kontener', style: { maxHeight: 'calc(100vh - 250px)' } },
      h('table', { class: 'tabela' }, h('thead', {}, h('tr', {},
        naglowek('Adres', 'adres'), naglowek('Klient', 'klient'), naglowek('Zlecenie', 'nrZlecenia'), naglowek('Status Varmero', 'statusVarmero'),
        naglowek('Etap', 'etap'), naglowek('Instalator', 'instalator'), naglowek('Odbiór', 'dataOtrzymania'), naglowek('Model', 'model'),
        h('th', {}, 'Internet'), naglowek('Zmiana w Varmero', 'statusZmiana'))), tbody))));

  function naglowek(tekst, pole) {
    return h('th', { style: { cursor: 'pointer' }, title: 'Sortuj', onclick: () => { sortuj = { pole, malejaco: sortuj.pole === pole ? !sortuj.malejaco : false }; rysuj(); } }, tekst);
  }

  function pasuje(w) {
    if (filtr.inwestycja === 'brak' ? w.inwestycjaId : filtr.inwestycja && w.inwestycjaId !== filtr.inwestycja) return false;
    if (filtr.etap && w.etap !== filtr.etap && !(filtr.etap === 'do_poprawy' && w.etap === 'do_wyjasnienia')) return false;
    if (filtr.status && w.statusVarmero !== filtr.status) return false;
    if (filtr.instalator === 'brak' ? w.instalatorId : filtr.instalator && w.instalatorId !== filtr.instalator) return false;
    if (filtr.zrodlo && w.zrodlo !== filtr.zrodlo) return false;
    if (filtr.szukaj) {
      const t = filtr.szukaj.toLowerCase();
      if (![w.adres, w.arkuszAdres, w.gmina, w.klient, w.arkuszKlient, w.nrZlecenia, w.snWewn, w.snZewn, w.instalator, w.komentarzOem].some((x) => String(x || '').toLowerCase().includes(t))) return false;
    }
    return true;
  }

  function rysuj() {
    const lista = wpisy.filter(pasuje).sort((a, b) => {
      const x = String(a[sortuj.pole] || ''), y = String(b[sortuj.pole] || '');
      return (sortuj.malejaco ? -1 : 1) * x.localeCompare(y, 'pl', { numeric: true });
    });
    licznik.textContent = `${lista.length} z ${wpisy.length} adresów`;
    wyczysc(tbody, lista.length ? lista.slice(0, 600).map((w) => h('tr', { class: 'klikalny', onclick: () => otworz(w) },
      h('td', {}, h('strong', {}, w.arkuszAdres || w.adres || '–'), h('div', { class: 'drugorzedny' }, (w.gmina || '') + (inwestycja(w.inwestycjaId) ? ' · ' + inwestycja(w.inwestycjaId).nazwa : ''))),
      h('td', {}, w.arkuszKlient || w.klient || '–'),
      h('td', { class: 'wasko' }, w.nrZlecenia, w.zrodlo === 'poza aplikacją' ? h('div', { class: 'drugorzedny' }, 'poza aplikacją') : null),
      h('td', { class: 'wasko' }, znaczek(nazwaStatusu(w.statusVarmero), KOLORY_STATUSOW[w.statusVarmero])),
      h('td', { class: 'wasko' }, znaczek(nazwaEtapu(w.etap), KOLORY_ETAPOW[w.etap])),
      h('td', {}, w.instalator || h('span', { class: 'drugorzedny' }, '–'), w.wykonawca === 'podwykonawca' ? h('div', { class: 'drugorzedny' }, 'podwykonawca') : null),
      h('td', { class: 'wasko' }, dataPL(w.dataOtrzymania) || '–'),
      h('td', { class: 'wasko' }, w.model || '–'),
      h('td', { class: 'wasko' }, w.internet === 'tak' ? znaczek('tak', 'ok') : w.internet === 'nie' ? znaczek('brak', 'uwaga') : '–'),
      h('td', { class: 'wasko drugorzedny' }, dataCzasPL(w.statusZmiana))))
      : h('tr', {}, h('td', { colspan: 10, class: 'pusto' }, wpisy.length ? 'Brak adresów spełniających kryteria.' : 'Rejestr jest pusty. Kliknij „Odśwież statusy”, żeby pobrać zlecenia z Varmero.')));
  }

  /* ---------- panel szczegółów ---------- */
  let panel = null, zaslona = null;
  function zamknijPanel() { if (panel) { panel.remove(); zaslona.remove(); panel = null; } }

  function otworz(w) {
    zamknijPanel();
    const f = {};
    const pole = (nazwa, klucz, typ = 'text', opcje) => {
      const wartosc = w[klucz] || '';
      const wejscie = opcje ? h('select', { onchange: (e) => { f[klucz] = e.target.value; } }, opcje.map(([v, t]) => h('option', { value: v, selected: v === wartosc }, t)))
        : h('input', { type: typ, value: wartosc, oninput: (e) => { f[klucz] = e.target.value; } });
      return h('label', { class: 'pole' }, h('span', {}, nazwa), wejscie);
    };
    const wynikAkcji = h('div');
    const akcja = async (przycisk, fn) => {
      przycisk.disabled = true;
      try { await fn(); } catch (e) { wyczysc(wynikAkcji, h('div', { class: 'wynik blad' }, e.message)); }
      przycisk.disabled = false;
    };
    const problemy = Array.isArray(w.problemy) ? w.problemy : [];

    zaslona = h('div', { class: 'zaslona', onclick: zamknijPanel });
    panel = h('aside', { class: 'panel', role: 'dialog', 'aria-label': 'Szczegóły adresu' },
      h('div', { class: 'panel-naglowek' },
        h('div', {}, h('h3', {}, w.arkuszAdres || w.adres || w.nrZlecenia), h('div', { class: 'wiersz-akcji', style: { marginTop: '6px' } },
          znaczek(nazwaStatusu(w.statusVarmero), KOLORY_STATUSOW[w.statusVarmero]), znaczek(nazwaEtapu(w.etap), KOLORY_ETAPOW[w.etap]))),
        h('button', { class: 'przycisk duch maly', onclick: zamknijPanel, 'aria-label': 'Zamknij' }, ikona('x'))),
      h('div', { class: 'panel-tresc' },
        h('dl', { class: 'dane-lista' },
          h('dt', {}, 'Zlecenie Varmero'), h('dd', {}, w.nrZlecenia || '–'),
          h('dt', {}, 'Adres w Varmero'), h('dd', {}, [w.adres, w.kodPocztowy, w.gmina && 'gm. ' + w.gmina].filter(Boolean).join(', ')),
          w.arkuszAdres ? [h('dt', {}, 'W tabeli inwestycji'), h('dd', {}, `${w.arkuszAdres} – ${w.arkuszKlient}` + (w.arkuszKomorka ? ` (komórka ${w.arkuszKomorka}: ${w.arkuszStatus})` : ''))] : null,
          h('dt', {}, 'Klient (Varmero)'), h('dd', {}, w.klient || '–'),
          h('dt', {}, 'Model / numery'), h('dd', {}, `${w.model || '–'} · box ${w.snWewn || '–'} · jedn. zewn. ${w.snZewn || '–'}`),
          h('dt', {}, 'Internet'), h('dd', {}, w.internet === 'tak' ? 'pompa wysyła dane' : w.internet === 'nie' ? 'brak danych z pompy' + (w.ostatniKontakt ? ' od ' + dataCzasPL(w.ostatniKontakt) : '') : 'nie sprawdzono'),
          h('dt', {}, 'Komentarz OEM'), h('dd', {}, w.komentarzOem || '–', w.kodOem ? ` (kod ${w.kodOem})` : ''),
          h('dt', {}, 'Pliki w Varmero'), h('dd', {}, (w.plikiVarmero || '0') + (w.zrodlo ? ' · ' + w.zrodlo : '') + (w.wyslanoDoVarmero ? ' · wysłano ' + dataCzasPL(w.wyslanoDoVarmero) + ' (' + w.wyslal + ')' : '')),
          h('dt', {}, 'Kompletność'), h('dd', {}, w.kompletnosc || 'nie sprawdzono'),
          w.plikNazwa ? [h('dt', {}, 'Protokół (Dysk)'), h('dd', {}, w.plikNazwa)] : null),
        problemy.length ? h('div', { class: 'problemy' }, problemy.slice(0, 12).map((p) => h('div', { class: 'problem ' + p.poziom }, ikona(p.poziom === 'blad' ? 'blad' : 'uwaga'), h('span', { class: 'tekst' }, p.tekst)))) : null,
        h('div', { class: 'oddzielnik' }),
        h('h4', {}, 'Odbiór protokołu'),
        h('div', { class: 'pola' },
          pole('Instalator', 'instalatorId', 'text', [['', '– nieprzypisany –'], ...S.instalatorzy.map((i) => [i.id, i.nazwisko + (i.imie ? ' ' + i.imie : '') + (i.podwykonawca ? ' (podwykonawca)' : '')])]),
          pole('Data otrzymania protokołu', 'dataOtrzymania', 'date'),
          pole('Data uruchomienia', 'dataUruchomienia', 'date'),
          pole('Inwestycja', 'inwestycjaId', 'text', [['', '– brak –'], ...S.inwestycje.map((i) => [i.id, i.nazwa])]),
          pole('Klient (do zestawienia)', 'klient'),
          pole('Model pompy', 'model')),
        h('label', { class: 'pole' }, h('span', {}, 'Uwagi (trafią do zestawienia)'), h('textarea', { oninput: (e) => { f.uwagi = e.target.value; } }, w.uwagi || '')),
        h('h4', {}, 'Rozliczenie z OEM'),
        h('div', { class: 'pola' },
          pole('Zestawienie przekazane do OEM', 'zestawienieData', 'date'),
          pole('Zgoda OEM na fakturę', 'zgodaFv', 'text', [['', 'brak decyzji'], ['tak', 'tak – można fakturować'], ['nie', 'nie – nie fakturować']]),
          pole('Data zgody OEM', 'zgodaFvData', 'date'),
          pole('Numer faktury', 'nrFaktury')),
        wynikAkcji),
      h('div', { class: 'panel-stopka' },
        h('button', { class: 'przycisk duch', onclick: (e) => akcja(e.currentTarget, async () => {
          const p = await api('protokol.pobierz', { id: w.id });
          const pdf = await otworzPdf(buforZBase64(p.pdfBase64));
          await pokazStrone(pdf, 1, p.nazwa + ' (' + p.zrodlo + ')');
        }) }, ikona('oko'), 'Pokaż protokół'),
        w.zrodlo === 'poza aplikacją' && !w.instalatorId ? h('button', { class: 'przycisk duch', title: 'Odczyta podpis instalatora z protokołu dodanego w portalu', onclick: (e) => akcja(e.currentTarget, async () => {
          const r = await api('protokol.rozpoznajInstalatora', { id: w.id });
          const i = instalator(r.instalatorId);
          wyczysc(wynikAkcji, h('div', { class: 'wynik ' + (i ? 'ok' : 'uwaga') }, `Podpis instalatora na protokole: „${r.podpis || 'nieczytelny'}”. ` + (i ? `Proponuję: ${i.nazwisko}. Wybierz go powyżej i zapisz.` : 'Nie rozpoznano – wskaż instalatora ręcznie.')));
          if (i) { f.instalatorId = i.id; panel.querySelector('select').value = i.id; }
          if (r.dataUruchomienia && !w.dataUruchomienia) f.dataUruchomienia = r.dataUruchomienia;
        }) }, 'Rozpoznaj instalatora') : null,
        w.instalatorId && w.dataOtrzymania && w.inwestycjaId && w.arkuszStatus !== 'zapisano' ? h('button', { class: 'przycisk duch', onclick: (e) => akcja(e.currentTarget, async () => {
          const r = await api('wpis.zapiszWTabeli', { id: w.id });
          wyczysc(wynikAkcji, h('div', { class: 'wynik ' + (r.status === 'zapisano' ? 'ok' : 'uwaga') }, r.status === 'zapisano' ? `Zapisano „${r.tekst}” w komórce ${r.komorka}.` : (r.powod || 'Nie zapisano.')));
          if (r.status === 'zapisano') { wpisy = await wczytajRejestr(true); rysuj(); }
        }) }, ikona('tabela'), 'Zapisz w tabeli inwestycji') : null,
        w.plikId && ['ts_new', 'ts_assigned', 'ts_accepted', 'ts_inprogress'].includes(w.statusVarmero) ? h('button', { class: 'przycisk duch', onclick: (e) => akcja(e.currentTarget, async () => {
          const tak = await potwierdz('Wysłać do Varmero?', `Protokół zostanie dodany do zlecenia ${w.nrZlecenia} (${w.adres}), w notatkach wpiszę „${S.notatka}”, a status zmienię przez „Uruchomiono poprawnie”.` + (w.kompletnosc === 'braki' ? ' UWAGA: protokół ma braki – OEM może go odrzucić.' : ''), { tak: 'Wyślij do Varmero' });
          if (!tak) return;
          const r = await api('protokol.wyslij', { id: w.id, potwierdzam: true, wysylamMimoBrakow: w.kompletnosc === 'braki' });
          wyczysc(wynikAkcji, h('div', { class: 'wynik ' + (r.ok ? 'ok' : 'uwaga') }, r.komunikat));
          wpisy = await wczytajRejestr(true); rysuj();
        }) }, ikona('wyslij'), 'Wyślij do Varmero') : null,
        h('button', { class: 'przycisk glowny', onclick: (e) => akcja(e.currentTarget, async () => {
          if (!Object.keys(f).length) return zamknijPanel();
          const nowy = await api('wpis.edytuj', { id: w.id, wersja: w.wersja, zmiany: f });
          zaktualizujWpis(nowy);
          wpisy = S.rejestr;
          komunikat('Zapisano zmiany.', 'ok');
          zamknijPanel(); rysuj();
        }) }, 'Zapisz zmiany')));
    document.body.append(zaslona, panel);
    requestAnimationFrame(() => panel.classList.add('otwarty'));
  }

  rysuj();
  const doOtwarcia = parametry.get('wpis');
  if (doOtwarcia) { const w = wpisy.find((x) => x.id === doOtwarcia); if (w) otworz(w); }
  window.addEventListener('hashchange', zamknijPanel, { once: true });
}

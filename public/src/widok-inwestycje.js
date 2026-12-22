// Inwestycje: lista i formularz dodawania (link do tabeli montażowej, rozpoznanie kolumn po nagłówkach).
import { api } from './api.js';
import { h, wyczysc, ikona, komunikat, blad, znaczek, okno, potwierdz } from './ui.js';
import { S, wczytajStart, wczytajRejestr, czyAdmin } from './stan.js';

export async function widok(el) {
  let wpisy = await wczytajRejestr();
  const lista = h('div');

  el.append(
    h('div', { class: 'strona-naglowek' },
      h('div', {}, h('h2', {}, 'Inwestycje'), h('p', {}, 'Inwestycja = gminy z Varmero + tabela montażowa w Google Sheets, do której aplikacja wpisuje odbiór protokołu.')),
      h('div', { class: 'akcje' }, h('button', { class: 'przycisk glowny', onclick: () => formularz(null) }, 'Dodaj inwestycję'))),
    lista);

  function rysuj() {
    const gminyBez = {};
    wpisy.filter((w) => !w.inwestycjaId).forEach((w) => { const g = String(w.gmina || '').trim() || '(brak)'; gminyBez[g] = (gminyBez[g] || 0) + 1; });
    wyczysc(lista,
      S.inwestycje.length ? S.inwestycje.map((i) => {
        const n = wpisy.filter((w) => w.inwestycjaId === i.id).length;
        return h('div', { class: 'karta' },
          h('div', { class: 'karta-tytul' },
            h('div', {}, h('h3', {}, i.nazwa, ' ', i.aktywna ? null : znaczek('nieaktywna')), h('p', {}, 'Gminy w Varmero: ' + i.gminy.join(', ') + ` · ${n} adresów w rejestrze`)),
            h('button', { class: 'przycisk drugi maly', onclick: () => formularz(i) }, 'Edytuj')),
          h('div', { class: 'karta-tresc' }, i.arkuszId ? h('dl', { class: 'dane-lista' },
            h('dt', {}, 'Tabela montażowa'), h('dd', {}, h('a', { href: i.arkuszUrl, target: '_blank', rel: 'noopener' }, i.arkuszNazwa || 'arkusz'), ` → karta „${i.karta}”`),
            h('dt', {}, 'Kolumny'), h('dd', {}, `klient ${i.kolKlient}, adres ${i.kolAdres}${i.kolGmina ? ', gmina ' + i.kolGmina : ''}, odbiór protokołu ${i.kolProtokol} · dane od wiersza ${i.pierwszyWiersz}`),
            h('dt', {}, 'Folder na protokoły'), h('dd', {}, i.folderId ? h('a', { href: 'https://drive.google.com/drive/folders/' + i.folderId, target: '_blank', rel: 'noopener' }, 'otwórz folder') : 'folder z ustawień administratora / ' + i.nazwa))
            : h('p', { class: 'drobny' }, 'Bez tabeli montażowej – odbiór będzie tylko w rejestrze aplikacji.')));
      }) : h('div', { class: 'karta' }, h('div', { class: 'pusto' }, 'Nie ma jeszcze żadnej inwestycji.')),
      Object.keys(gminyBez).length ? h('div', { class: 'karta' },
        h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Gminy z Varmero bez inwestycji'), h('p', {}, 'Zlecenia z tych gmin nie są przypisane do żadnej inwestycji. Dopisz gminę do inwestycji (dokładnie jak w Varmero).'))),
        h('div', { class: 'karta-tresc wiersz-akcji' }, Object.entries(gminyBez).sort((a, b) => b[1] - a[1]).map(([g, n]) => znaczek(`${g} (${n})`)))) : null);
  }

  async function formularz(i) {
    const d = i ? { ...i, gminy: i.gminy.join(', '), arkuszUrl: i.arkuszUrl, folderUrl: i.folderId ? 'https://drive.google.com/drive/folders/' + i.folderId : '' } :
      { nazwa: '', gminy: '', arkuszUrl: '', karta: '', kolKlient: '', kolAdres: '', kolGmina: '', kolProtokol: '', wierszNaglowka: '', pierwszyWiersz: '', folderUrl: '', aktywna: true, uwagi: '' };
    let struktura = null;
    const kartyBox = h('div'), strukturaBox = h('div'), komunikatBox = h('div');
    const wejscie = (klucz, atr = {}) => h('input', { value: d[klucz] || '', oninput: (e) => { d[klucz] = e.target.value; }, ...atr });

    async function wczytajKarty() {
      wyczysc(kartyBox, h('p', { class: 'drobny' }, h('span', { class: 'krecek maly' }), ' Otwieram arkusz…'));
      try {
        const k = await api('inwestycje.karty', { url: d.arkuszUrl });
        const sel = h('select', { onchange: (e) => { d.karta = e.target.value; rozpoznaj(); } },
          h('option', { value: '' }, '– wybierz kartę z pompami ciepła –'), k.karty.map((x) => h('option', { value: x.nazwa, selected: x.nazwa === d.karta }, x.nazwa)));
        wyczysc(kartyBox, h('label', { class: 'pole' }, h('span', {}, `Karta w arkuszu „${k.nazwa}”`), sel));
        if (d.karta) rozpoznaj();
      } catch (e) { wyczysc(kartyBox, h('div', { class: 'wynik blad' }, e.message)); }
    }

    async function rozpoznaj() {
      wyczysc(strukturaBox, h('p', { class: 'drobny' }, h('span', { class: 'krecek maly' }), ' Rozpoznaję kolumny po nagłówkach…'));
      try {
        struktura = await api('inwestycje.struktura', { url: d.arkuszUrl, karta: d.karta });
        const p = struktura.propozycja;
        if (!i || !d.kolKlient) Object.assign(d, { kolKlient: p.kolKlient || '', kolAdres: p.kolAdres || '', kolGmina: p.kolGmina || '', kolProtokol: p.kolProtokol || '' });
        d.wierszNaglowka = struktura.wierszNaglowka;
        if (!i || !d.pierwszyWiersz) d.pierwszyWiersz = struktura.pierwszyWiersz;
        const opcje = (klucz, pusta) => h('select', { onchange: (e) => { d[klucz] = e.target.value; } },
          h('option', { value: '' }, pusta), struktura.kolumny.map((k) => h('option', { value: k.litera, selected: k.litera === d[klucz] }, `${k.litera} – ${k.naglowek.slice(0, 60)}`)),
          klucz === 'kolProtokol' ? h('option', { value: struktura.pierwszaWolnaKolumna, selected: d[klucz] === struktura.pierwszaWolnaKolumna }, `${struktura.pierwszaWolnaKolumna} – pierwsza wolna kolumna (trzeba w niej dopisać nagłówek)`) : null);
        wyczysc(strukturaBox,
          h('p', { class: 'drobny' }, `Nagłówek w wierszu ${struktura.wierszNaglowka}, dane od wiersza ${struktura.pierwszyWiersz}. Sprawdź propozycję kolumn:`),
          h('div', { class: 'pola' },
            h('label', { class: 'pole' }, h('span', {}, 'Imię i nazwisko klienta'), opcje('kolKlient', '– wybierz –')),
            h('label', { class: 'pole' }, h('span', {}, 'Adres'), opcje('kolAdres', '– wybierz –')),
            h('label', { class: 'pole' }, h('span', {}, 'Gmina (opcjonalnie)'), opcje('kolGmina', '– brak –')),
            h('label', { class: 'pole' }, h('span', {}, 'Kolumna „protokół Varmero” (instalator i data)'), opcje('kolProtokol', '– wybierz –')),
            h('label', { class: 'pole' }, h('span', {}, 'Pierwszy wiersz danych'), h('input', { type: 'number', min: 2, value: d.pierwszyWiersz, oninput: (e) => { d.pierwszyWiersz = e.target.value; } }))),
          struktura.kolumnaProtokoluMaFormule ? h('div', { class: 'uwaga-ramka', style: { marginTop: '10px' } },
            'W nagłówku kolumny protokołu jest formuła poprzedniej wersji (pobiera dane z karty „Odbiory Varmero”). Żeby aplikacja mogła wpisywać odbiory, administrator musi zamienić ją na zwykły nagłówek – przycisk pojawi się po zapisaniu inwestycji.') : null);
      } catch (e) { wyczysc(strukturaBox, h('div', { class: 'wynik blad' }, e.message)); }
    }

    const zapisano = await okno((zamknij) => {
      const tresc = h('div', { class: 'okno-tresc' },
        h('h2', {}, i ? 'Edytuj inwestycję' : 'Nowa inwestycja'),
        h('div', { class: 'pola' },
          h('label', { class: 'pole' }, h('span', {}, 'Nazwa inwestycji'), wejscie('nazwa', { placeholder: 'np. Zagórów' })),
          h('label', { class: 'pole' }, h('span', {}, 'Gminy (tak jak w Varmero, po przecinku)'), wejscie('gminy', { placeholder: 'np. Łącko, Łabowa, Stary Sącz' })),
          h('label', { class: 'pole szerokie' }, h('span', {}, 'Link do tabeli montażowej (Google Sheets)'),
            h('div', { class: 'wiersz-akcji' }, wejscie('arkuszUrl', { placeholder: 'https://docs.google.com/spreadsheets/d/…', style: { flex: 1 } }),
              h('button', { class: 'przycisk drugi', onclick: wczytajKarty }, 'Wczytaj karty')))),
        kartyBox, strukturaBox,
        h('label', { class: 'pole' }, h('span', {}, 'Folder na protokoły PDF (link do folderu na Dysku, np. „7. Protokoły/POMPY”) – opcjonalnie'), wejscie('folderUrl', { placeholder: 'https://drive.google.com/drive/folders/…' })),
        h('label', { class: 'potwierdzenie' }, h('input', { type: 'checkbox', checked: d.aktywna !== false, onchange: (e) => { d.aktywna = e.target.checked; } }), 'Inwestycja aktywna'),
        komunikatBox,
        h('div', { class: 'okno-przyciski' },
          h('button', { class: 'przycisk duch', onclick: () => zamknij(false) }, 'Anuluj'),
          h('button', { class: 'przycisk glowny', onclick: async (e) => {
            e.target.disabled = true;
            try {
              const w = await api('inwestycje.zapisz', { ...d, id: i ? i.id : undefined, wersja: i ? i.wersja : undefined });
              komunikat('Zapisano inwestycję „' + w.nazwa + '”' + (w.przypisanoWpisow ? `, przypisano ${w.przypisanoWpisow} adresów z rejestru` : '') + '.', 'ok');
              zamknij(w);
            } catch (er) { wyczysc(komunikatBox, h('div', { class: 'wynik blad' }, er.message)); e.target.disabled = false; }
          } }, 'Zapisz')));
      if (i && d.arkuszUrl) { wczytajKarty(); }
      if (i && czyAdmin()) {
        tresc.insertBefore(h('div', { class: 'wiersz-akcji' }, h('button', { class: 'przycisk duch maly', onclick: async () => {
          const tak = await potwierdz('Zamienić formułę na zwykły nagłówek?', `W tabeli „${i.arkuszNazwa}”, karta „${i.karta}”, komórka ${i.kolProtokol}${i.wierszNaglowka || 1}: formuła poprzedniej wersji zostanie zastąpiona samym nagłówkiem. Pozostałe kolumny i dane nie zmienią się. Karta „Odbiory Varmero” przestanie być potrzebna (aplikacja jej nie usuwa).`, { tak: 'Zamień formułę' });
          if (!tak) return;
          try { const r = await api('inwestycje.przygotujKolumne', { id: i.id, potwierdzam: true }); komunikat(r.zmieniono ? `Nagłówek „${r.naglowek}” – formuła usunięta.` : 'W nagłówku nie było formuły – nic nie zmieniono.', 'ok'); } catch (er) { blad(er); }
        } }, 'Przygotuj kolumnę protokołu (usuń formułę poprzedniej wersji)')), komunikatBox);
      }
      return tresc;
    }, { szerokie: true });
    if (zapisano) { await wczytajStart(); wpisy = await wczytajRejestr(true); rysuj(); }
  }

  rysuj();
}

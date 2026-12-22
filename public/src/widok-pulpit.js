// Pulpit: najważniejsze liczby, stan inwestycji, ostatnie uwagi OEM.
import { h, znaczek, dataPL, KOLORY_ETAPOW } from './ui.js';
import { S, wczytajRejestr, nazwaEtapu, inwestycja } from './stan.js';

const ETAPY_OTRZYMANE = ['otrzymany', 'do_poprawy', 'oczekuje_oem', 'do_wyjasnienia', 'zweryfikowany', 'zestawienie_oem', 'zgoda_fv', 'zafakturowane'];

export async function widok(el, { nawiguj }) {
  const wpisy = await wczytajRejestr();
  const ile = (f) => wpisy.filter(f).length;
  const etap = (k) => (w) => w.etap === k;
  const kafelki = [
    { l: wpisy.length, t: 'Wszystkie instalacje (uruchomienia w Varmero)', k: '' },
    { l: ile(etap('oczekuje_na_protokol')), t: 'Brakujące protokoły', k: 'akcent', f: 'oczekuje_na_protokol' },
    { l: ile((w) => ETAPY_OTRZYMANE.includes(w.etap)), t: 'Otrzymane protokoły', k: '' },
    { l: ile((w) => w.etap === 'do_poprawy' || w.etap === 'do_wyjasnienia'), t: 'Wymagają poprawy lub wyjaśnienia', k: 'uwaga', f: 'do_poprawy' },
    { l: ile(etap('oczekuje_oem')), t: 'Czekają na weryfikację OEM', k: '', f: 'oczekuje_oem' },
    { l: ile(etap('zgoda_fv')), t: 'Gotowe do fakturowania (zgoda OEM)', k: 'ok', f: 'zgoda_fv' }
  ];

  const inwestycje = S.inwestycje.filter((i) => i.aktywna);
  const grupy = inwestycje.map((i) => ({ i, w: wpisy.filter((w) => w.inwestycjaId === i.id) }));
  const bez = wpisy.filter((w) => !w.inwestycjaId);
  const kolumny = ['oczekuje_na_protokol', 'otrzymany', 'do_poprawy', 'oczekuje_oem', 'zweryfikowany', 'zestawienie_oem', 'zgoda_fv', 'zafakturowane'];
  const KROTKO = { oczekuje_na_protokol: 'Brak protokołu', otrzymany: 'Otrzymany', do_poprawy: 'Do poprawy', oczekuje_oem: 'Czeka na OEM', zweryfikowany: 'Zweryfikowany', zestawienie_oem: 'W zestawieniu', zgoda_fv: 'Zgoda na FV', zafakturowane: 'Zafakturowane' };

  const uwagiOem = wpisy.filter((w) => w.komentarzOem && w.statusVarmero !== 'ts_closed')
    .sort((a, b) => String(b.statusZmiana).localeCompare(String(a.statusZmiana))).slice(0, 12);

  el.append(
    h('div', { class: 'strona-naglowek' },
      h('div', {}, h('h2', {}, 'Pulpit'), h('p', {}, 'Stan uruchomień pomp Varmero i rozliczeń z OEM Energy.')),
      h('div', { class: 'akcje' }, h('button', { class: 'przycisk glowny', onclick: () => nawiguj('dodaj') }, 'Dodaj protokół'))),
    h('div', { class: 'kafelki' }, kafelki.map((k) =>
      h('button', { class: 'kafelek ' + k.k, onclick: () => nawiguj('rejestr' + (k.f ? '?etap=' + k.f : '')) },
        h('div', { class: 'liczba' }, k.l), h('div', { class: 'etykieta' }, k.t)))),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Inwestycje'), h('p', {}, 'Liczba adresów na każdym etapie – kliknij inwestycję, żeby zobaczyć listę.'))),
      h('div', { class: 'tabela-kontener' }, h('table', { class: 'tabela' },
        h('thead', {}, h('tr', {}, h('th', { style: { minWidth: '240px' } }, 'Inwestycja'), h('th', { class: 'liczba' }, 'Razem'), kolumny.map((k) => h('th', { class: 'liczba', title: nazwaEtapu(k) }, KROTKO[k])))),
        h('tbody', {},
          grupy.length || bez.length ? null : h('tr', {}, h('td', { colspan: 10, class: 'pusto' }, 'Brak inwestycji. Dodaj pierwszą w sekcji „Inwestycje”.')),
          grupy.map(({ i, w }) => h('tr', { class: 'klikalny', onclick: () => nawiguj('rejestr?inwestycja=' + i.id) },
            h('td', {}, h('strong', {}, i.nazwa), h('div', { class: 'drugorzedny' }, i.gminy.join(', '))),
            h('td', { class: 'liczba' }, w.length),
            kolumny.map((k) => { const n = w.filter((x) => x.etap === k || (k === 'do_poprawy' && x.etap === 'do_wyjasnienia')).length; return h('td', { class: 'liczba' }, n || '·'); }))),
          bez.length ? h('tr', { class: 'klikalny', onclick: () => nawiguj('rejestr?inwestycja=brak') },
            h('td', {}, h('em', {}, 'Bez przypisanej inwestycji'), h('div', { class: 'drugorzedny' }, 'Gminy z Varmero, których nie ma w żadnej inwestycji')),
            h('td', { class: 'liczba' }, bez.length),
            kolumny.map((k) => { const n = bez.filter((x) => x.etap === k).length; return h('td', { class: 'liczba' }, n || '·'); })) : null)))),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Uwagi OEM do wyjaśnienia'), h('p', {}, 'Ostatnie komentarze z portalu przy zleceniach, które nie są jeszcze zamknięte.'))),
      uwagiOem.length ? h('div', { class: 'tabela-kontener' }, h('table', { class: 'tabela' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Adres'), h('th', {}, 'Inwestycja'), h('th', {}, 'Etap'), h('th', {}, 'Komentarz OEM'))),
        h('tbody', {}, uwagiOem.map((w) => h('tr', { class: 'klikalny', onclick: () => nawiguj('rejestr?wpis=' + encodeURIComponent(w.id)) },
          h('td', {}, h('strong', {}, w.adres || '–'), h('div', { class: 'drugorzedny' }, w.gmina)),
          h('td', {}, (inwestycja(w.inwestycjaId) || {}).nazwa || '–'),
          h('td', {}, znaczek(nazwaEtapu(w.etap), KOLORY_ETAPOW[w.etap])),
          h('td', {}, w.komentarzOem)))))) : h('div', { class: 'pusto' }, 'Brak otwartych uwag OEM.'))
  );
}

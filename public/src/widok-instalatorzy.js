// Instalatorzy: edytowalna lista (FlexiPower i podwykonawcy), aliasy do rozpoznawania podpisów.
import { api } from './api.js';
import { h, wyczysc, komunikat, znaczek, okno } from './ui.js';
import { S, wczytajStart, wczytajRejestr } from './stan.js';

export async function widok(el) {
  const wpisy = await wczytajRejestr();
  const tbody = h('tbody');
  el.append(
    h('div', { class: 'strona-naglowek' },
      h('div', {}, h('h2', {}, 'Instalatorzy'), h('p', {}, 'Osoby, od których odbieramy protokoły. Podwykonawcy (np. Łopaciuk) też trafiają do zestawień dla OEM.')),
      h('div', { class: 'akcje' }, h('button', { class: 'przycisk glowny', onclick: () => formularz(null) }, 'Dodaj instalatora'))),
    h('div', { class: 'karta' }, h('div', { class: 'tabela-kontener' }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Nazwisko i imię'), h('th', {}, 'Firma'), h('th', {}, 'Telefon'), h('th', {}, 'Podpis rozpoznawany też jako'), h('th', { class: 'liczba' }, 'Protokoły'), h('th', {}, 'Stan'))),
      tbody))));

  function rysuj() {
    wyczysc(tbody, S.instalatorzy.length ? S.instalatorzy.map((i) => h('tr', { class: 'klikalny', onclick: () => formularz(i) },
      h('td', {}, h('strong', {}, i.nazwisko), i.imie ? ' ' + i.imie : ''),
      h('td', {}, i.podwykonawca ? znaczek('podwykonawca', 'fiolet') : znaczek('FlexiPower', 'marka'), i.firma ? h('div', { class: 'drugorzedny' }, i.firma) : null),
      h('td', {}, i.telefon || '–'),
      h('td', { class: 'drugorzedny' }, i.aliasy || '–'),
      h('td', { class: 'liczba' }, wpisy.filter((w) => w.instalatorId === i.id).length),
      h('td', {}, i.aktywny ? znaczek('aktywny', 'ok') : znaczek('nieaktywny'))))
      : h('tr', {}, h('td', { colspan: 6, class: 'pusto' }, 'Lista jest pusta. Dodaj instalatorów (własnych i podwykonawców), których podpisy są na protokołach.')));
  }

  async function formularz(i) {
    const d = i ? { ...i } : { imie: '', nazwisko: '', firma: '', podwykonawca: false, telefon: '', aliasy: '', aktywny: true };
    const bladBox = h('div');
    const pole = (nazwa, klucz, atr = {}) => h('label', { class: 'pole' }, h('span', {}, nazwa), h('input', { value: d[klucz] || '', oninput: (e) => { d[klucz] = e.target.value; }, ...atr }));
    const w = await okno((zamknij) => h('div', { class: 'okno-tresc' },
      h('h2', {}, i ? 'Edytuj instalatora' : 'Nowy instalator'),
      h('div', { class: 'pola' }, pole('Nazwisko', 'nazwisko'), pole('Imię', 'imie'), pole('Telefon', 'telefon'), pole('Firma (dla podwykonawcy)', 'firma')),
      pole('Inne zapisy nazwiska w podpisie (po przecinku, np. bez polskich znaków)', 'aliasy', { placeholder: 'np. nazwisko bez polskich znaków' }),
      h('label', { class: 'potwierdzenie' }, h('input', { type: 'checkbox', checked: d.podwykonawca, onchange: (e) => { d.podwykonawca = e.target.checked; } }), 'Podwykonawca (uruchamia samodzielnie na firmowym koncie Varmero)'),
      h('label', { class: 'potwierdzenie' }, h('input', { type: 'checkbox', checked: d.aktywny, onchange: (e) => { d.aktywny = e.target.checked; } }), 'Aktywny (widoczny na liście przy odbiorze)'),
      bladBox,
      h('div', { class: 'okno-przyciski' },
        h('button', { class: 'przycisk duch', onclick: () => zamknij(null) }, 'Anuluj'),
        h('button', { class: 'przycisk glowny', onclick: async (e) => {
          e.target.disabled = true;
          try { zamknij(await api('instalatorzy.zapisz', d)); } catch (er) { wyczysc(bladBox, h('div', { class: 'wynik blad' }, er.message)); e.target.disabled = false; }
        } }, 'Zapisz'))));
    if (w) { komunikat('Zapisano: ' + w.nazwisko, 'ok'); await wczytajStart(); rysuj(); }
  }
  rysuj();
}

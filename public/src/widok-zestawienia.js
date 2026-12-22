// Zestawienia dla OEM Energy: podgląd, Excel jak „Biała/Galewice PC do FV.xlsx”, szkic e-maila (.eml), etapy rozliczenia.
import { api } from './api.js';
import { h, wyczysc, ikona, komunikat, blad, znaczek, dataPL, dzisISO, plikDoPobrania, okno, KOLORY_ETAPOW, KOLORY_STATUSOW } from './ui.js';
import { S, wczytajRejestr, nazwaEtapu, nazwaStatusu } from './stan.js';
import { zestawienieXlsx } from './excel.js';
import { szkicEml, trescDoOem } from './eml.js';

const Z_PROTOKOLEM = ['ts_completed', 'ts_closed', 'ts_tobesettled', 'ts_objections'];
const ZAKRESY = {
  varmero: { nazwa: 'Protokół dodany w Varmero, jeszcze niezafakturowane', f: (w) => Z_PROTOKOLEM.includes(w.statusVarmero) && !w.nrFaktury },
  zweryfikowane: { nazwa: 'Tylko zweryfikowane przez OEM (status „Zamknięte”), niezafakturowane', f: (w) => w.statusVarmero === 'ts_closed' && !w.nrFaktury },
  wszystkie: { nazwa: 'Wszystkie adresy inwestycji', f: () => true }
};

export async function widok(el) {
  const st = { inwestycjaId: (S.inwestycje.find((i) => i.aktywna) || {}).id || '', zakres: 'varmero', bezPrzekazanych: false, dane: null, odznaczone: new Set(), edycje: {} };
  const tresc = h('div');
  el.append(
    h('div', { class: 'strona-naglowek' },
      h('div', {}, h('h2', {}, 'Zestawienia OEM'), h('p', {}, 'Lista adresów do weryfikacji przez OEM przed wystawieniem faktury – uruchomienia FlexiPower i podwykonawcy.'))),
    h('div', { class: 'wyszukiwarka' },
      h('select', { onchange: (e) => { st.inwestycjaId = e.target.value; wczytaj(); } },
        S.inwestycje.length ? S.inwestycje.map((i) => h('option', { value: i.id, selected: i.id === st.inwestycjaId }, i.nazwa + (i.aktywna ? '' : ' (nieaktywna)'))) : h('option', { value: '' }, 'Brak inwestycji')),
      h('select', { onchange: (e) => { st.zakres = e.target.value; rysuj(); } }, Object.entries(ZAKRESY).map(([k, z]) => h('option', { value: k }, z.nazwa))),
      h('label', { class: 'potwierdzenie', style: { padding: '8px 12px' } }, h('input', { type: 'checkbox', onchange: (e) => { st.bezPrzekazanych = e.target.checked; rysuj(); } }), 'Pomiń adresy już przekazane w zestawieniu')),
    tresc);

  async function wczytaj() {
    if (!st.inwestycjaId) return wyczysc(tresc, h('div', { class: 'karta' }, h('div', { class: 'pusto' }, 'Najpierw dodaj inwestycję w sekcji „Inwestycje”.')));
    wyczysc(tresc, h('div', { class: 'karta' }, h('div', { class: 'pusto' }, h('div', { class: 'krecek' }), 'Przygotowuję zestawienie (dopasowuję adresy do tabeli inwestycji)…')));
    try {
      st.dane = await api('zestawienie.dane', { inwestycjaId: st.inwestycjaId });
      st.odznaczone = new Set();
      st.edycje = {};
      rysuj();
    } catch (e) { wyczysc(tresc, h('div', { class: 'wynik blad' }, e.message)); }
  }

  const wybrane = () => widoczne().filter((w) => !st.odznaczone.has(w.id));
  const doExcela = (w) => ({ ...w.excel, ...(st.edycje[w.id] || {}) });
  const komorka = (w, pole, brak) => {
    const v = doExcela(w)[pole];
    const wejscie = h('input', { value: v || '', title: 'Poprawka dotyczy tylko pliku Excel', style: { width: '100%', minWidth: pole === 'uwagi' ? '140px' : '110px', border: '1px solid transparent', borderRadius: '6px', padding: '5px 6px', background: v ? 'transparent' : (brak === 'blad' ? 'var(--blad-tlo)' : 'var(--uwaga-tlo)') },
      onfocus: (e) => { e.target.style.borderColor = 'var(--marka)'; }, onblur: (e) => { e.target.style.borderColor = 'transparent'; },
      onchange: (e) => { st.edycje[w.id] = { ...(st.edycje[w.id] || {}), [pole]: e.target.value }; } });
    return h('td', { style: { padding: '3px 6px' } }, wejscie);
  };
  function widoczne() {
    if (!st.dane) return [];
    return st.dane.wiersze.filter(ZAKRESY[st.zakres].f).filter((w) => !st.bezPrzekazanych || !w.zestawienieData)
      .sort((a, b) => (a.excel.gmina + ' ' + a.excel.adres).localeCompare(b.excel.gmina + ' ' + b.excel.adres, 'pl', { numeric: true }));
  }

  function rysuj() {
    if (!st.dane) return;
    const lista = widoczne(), wyb = wybrane();
    const pod = wyb.filter((w) => w.wykonawca === 'podwykonawca').length;
    const bezInst = wyb.filter((w) => !w.instalatorId).length;
    const braki = wyb.filter((w) => { const x = doExcela(w); return !x.klient || !x.adres || !x.model; });
    const inw = st.dane.inwestycja;
    wyczysc(tresc,
      st.dane.bladArkusza ? h('div', { class: 'uwaga-ramka', style: { marginBottom: '12px' } }, 'Nie udało się odczytać tabeli inwestycji – nazwiska i adresy są z Varmero. ' + st.dane.bladArkusza) : null,
      h('div', { class: 'karta' },
        h('div', { class: 'karta-tytul' },
          h('div', {}, h('h3', {}, `${inw.nazwa}: ${wyb.length} ${wyb.length === 1 ? 'adres' : 'adresów'} w zestawieniu`),
            h('p', {}, `FlexiPower: ${wyb.length - pod - bezInst} · podwykonawca: ${pod}` + (bezInst ? ` · bez wskazanego instalatora: ${bezInst}` : '') + (braki.length ? ` · ${braki.length} z brakującymi danymi` : '') + ' · komórki można poprawić przed pobraniem (zmiany tylko w pliku)')),
          h('div', { class: 'wiersz-akcji' },
            h('button', { class: 'przycisk drugi', disabled: !wyb.length, onclick: pobierzExcel }, ikona('pobierz'), 'Pobierz Excel'),
            h('button', { class: 'przycisk glowny', disabled: !wyb.length, onclick: szkicMaila }, ikona('poczta'), 'E-mail do OEM (Outlook)'))),
        h('div', { class: 'tabela-kontener', style: { maxHeight: 'calc(100vh - 330px)' } }, h('table', { class: 'tabela' },
          h('thead', {}, h('tr', {},
            h('th', {}, h('input', { type: 'checkbox', checked: lista.length && wyb.length === lista.length, onchange: (e) => { st.odznaczone = e.target.checked ? new Set() : new Set(lista.map((w) => w.id)); rysuj(); } })),
            h('th', {}, 'L.p.'), h('th', {}, 'Gmina'), h('th', {}, 'Imię i Nazwisko'), h('th', {}, 'Adres'), h('th', {}, 'Model pompy'), h('th', {}, 'Uwagi'),
            h('th', {}, 'Status Varmero'), h('th', {}, 'Etap'), h('th', {}, 'Instalator'))),
          h('tbody', {}, lista.length ? lista.map((w, i) => {
            const zazn = !st.odznaczone.has(w.id);
            return h('tr', { class: zazn ? '' : 'drugorzedny', style: zazn ? {} : { opacity: .5 } },
              h('td', { class: 'wasko' }, h('input', { type: 'checkbox', checked: zazn, onchange: (e) => { if (e.target.checked) st.odznaczone.delete(w.id); else st.odznaczone.add(w.id); rysuj(); } })),
              h('td', { class: 'wasko' }, zazn ? wyb.indexOf(w) + 1 : '–'),
              komorka(w, 'gmina', 'blad'), komorka(w, 'klient', 'blad'), komorka(w, 'adres', 'blad'), komorka(w, 'model', 'uwaga'), komorka(w, 'uwagi', ''),
              h('td', { class: 'wasko' }, znaczek(nazwaStatusu(w.statusVarmero), KOLORY_STATUSOW[w.statusVarmero])),
              h('td', { class: 'wasko' }, znaczek(nazwaEtapu(w.etap), KOLORY_ETAPOW[w.etap]), w.zestawienieData ? h('div', { class: 'drugorzedny' }, 'przekazano ' + dataPL(w.zestawienieData)) : null),
              h('td', {}, w.instalator || '–', w.wykonawca === 'podwykonawca' ? h('div', { class: 'drugorzedny' }, 'podwykonawca') : null));
          }) : h('tr', {}, h('td', { colspan: 10, class: 'pusto' }, 'Brak adresów w wybranym zakresie.')))))),
      h('div', { class: 'karta' },
        h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Etapy rozliczenia zaznaczonych adresów'),
          h('p', {}, 'Weryfikacja protokołu przez OEM to nie to samo co zgoda na fakturę – zgodę wpisz dopiero po odpowiedzi OEM.'))),
        h('div', { class: 'karta-tresc wiersz-akcji' },
          h('button', { class: 'przycisk drugi', disabled: !wyb.length, onclick: () => etap('zestawienie', 'Zestawienie przekazane do OEM', 'Data wysłania zestawienia') }, 'Oznacz: zestawienie przekazane do OEM'),
          h('button', { class: 'przycisk drugi', disabled: !wyb.length, onclick: () => etap('zgoda', 'Zgoda OEM na fakturę', 'Data potwierdzenia przez OEM') }, 'Oznacz: zgoda OEM na fakturę'),
          h('button', { class: 'przycisk drugi', disabled: !wyb.length, onclick: () => etap('faktura', 'Wystawiona faktura', 'Data faktury', true) }, 'Wpisz numer faktury'))));
  }

  function nazwaPliku() { return `${st.dane.inwestycja.nazwa} PC do FV.xlsx`.replace(/[\\/:*?"<>|]+/g, ' '); }

  async function zbudujExcel() {
    return zestawienieXlsx(wybrane().map(doExcela), { autor: S.nadawca || 'FlexiPower Group' });
  }

  async function pobierzExcel() {
    try {
      const bufor = await zbudujExcel();
      plikDoPobrania(nazwaPliku(), new Blob([bufor], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      komunikat(`Pobrano „${nazwaPliku()}” (${wybrane().length} adresów).`, 'ok');
    } catch (e) { blad(e); }
  }

  async function szkicMaila() {
    try {
      const oem = st.dane.oem || {};
      if (!oem.email) return komunikat('Administrator nie wpisał adresu e-mail OEM w ustawieniach.', 'blad');
      const inw = st.dane.inwestycja;
      const gminy = [...new Set(wybrane().map((w) => doExcela(w).gmina).filter(Boolean))];
      const bufor = await zbudujExcel();
      const eml = szkicEml({
        do: oem.osoba ? `${oem.osoba} <${oem.email}>` : oem.email,
        temat: `Uruchomienia pomp ciepła Varmero – gm. ${gminy.join(', ') || inw.nazwa} – prośba o weryfikację przed fakturą`,
        tresc: trescDoOem({ gmina: gminy.join(', '), inwestycja: inw.nazwa, liczba: wybrane().length, nadawca: S.nadawca || S.uzytkownik.imie }),
        zalacznik: { nazwa: nazwaPliku(), dane: bufor, typ: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
      });
      plikDoPobrania(`Zestawienie ${inw.nazwa} dla OEM.eml`, new Blob([eml], { type: 'message/rfc822' }));
      komunikat('Pobrano szkic wiadomości – otwórz plik .eml, Outlook pokaże gotową wiadomość z załącznikiem. Sprawdź treść i wyślij sam.', 'ok', 9000);
    } catch (e) { blad(e); }
  }

  async function etap(rodzaj, tytul, etykietaDaty, zFaktura) {
    const d = { data: dzisISO(), nrFaktury: '' };
    const ids = wybrane().map((w) => w.id);
    const ok = await okno((zamknij) => h('div', { class: 'okno-tresc' },
      h('h2', {}, tytul), h('p', {}, `Dotyczy ${ids.length} zaznaczonych adresów inwestycji ${st.dane.inwestycja.nazwa}.`),
      h('div', { class: 'pola' },
        zFaktura ? null : h('label', { class: 'pole' }, h('span', {}, etykietaDaty), h('input', { type: 'date', value: d.data, onchange: (e) => { d.data = e.target.value; } })),
        zFaktura ? h('label', { class: 'pole' }, h('span', {}, 'Numer faktury'), h('input', { oninput: (e) => { d.nrFaktury = e.target.value; } })) : null),
      h('div', { class: 'okno-przyciski' }, h('button', { class: 'przycisk duch', onclick: () => zamknij(false) }, 'Anuluj'), h('button', { class: 'przycisk glowny', onclick: () => zamknij(true) }, 'Zapisz'))));
    if (!ok) return;
    try {
      const r = await api('rozliczenie.hurtem', { rodzaj, ids, data: d.data, nrFaktury: d.nrFaktury });
      komunikat(`Zapisano dla ${r.zmieniono} adresów.`, 'ok');
      await wczytajRejestr(true);
      await wczytaj();
    } catch (e) { blad(e); }
  }

  await wczytaj();
}

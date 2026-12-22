// Protokoły Varmero – szkielet aplikacji: logowanie, układ, nawigacja.
import { KONFIG } from './config.js';
import { api, ustawSesje, jestSesja, poWylogowaniu, wyloguj } from './src/api.js';
import { tokenGoogle, ustawTokenLokalny, zapamietajEmail } from './src/google.js';
import { h, wyczysc, ikona, komunikat, blad, dataCzasPL } from './src/ui.js';
import { S, wczytajStart, wczytajRejestr, czyAdmin } from './src/stan.js';

const WIDOKI = [
  { id: 'pulpit', nazwa: 'Pulpit', ikona: 'pulpit', modul: './src/widok-pulpit.js' },
  { id: 'dodaj', nazwa: 'Dodaj protokół', ikona: 'dodaj', modul: './src/widok-dodaj.js' },
  { id: 'rejestr', nazwa: 'Rejestr uruchomień', ikona: 'rejestr', modul: './src/widok-rejestr.js' },
  { id: 'inwestycje', nazwa: 'Inwestycje', ikona: 'inwestycje', modul: './src/widok-inwestycje.js' },
  { id: 'instalatorzy', nazwa: 'Instalatorzy', ikona: 'instalatorzy', modul: './src/widok-instalatorzy.js' },
  { id: 'zestawienia', nazwa: 'Zestawienia OEM', ikona: 'zestawienia', modul: './src/widok-zestawienia.js' },
  { id: 'ustawienia', nazwa: 'Ustawienia administratora', ikona: 'ustawienia', modul: './src/widok-ustawienia.js', admin: true }
];

const korzen = document.getElementById('aplikacja');
let stanSerwera = null;

poWylogowaniu((powod) => { ekranLogowania(powod); });

async function start() {
  try {
    stanSerwera = await api('stan');
  } catch (e) {
    wyczysc(korzen, h('div', { class: 'logowanie' }, h('h1', {}, 'Brak połączenia'), h('p', {}, e.message),
      h('button', { class: 'przycisk glowny', onclick: () => location.reload() }, 'Spróbuj ponownie')));
    return;
  }
  if (!jestSesja()) return ekranLogowania();
  await wejdz();
}

async function wejdz() {
  try {
    await wczytajStart();
  } catch (e) {
    if (e.kod === 'sesja' || e.kod === 'brak_dostepu') return ekranLogowania(e.message);
    return wyczysc(korzen, h('div', { class: 'logowanie' }, h('h1', {}, 'Nie udało się wczytać danych'), h('p', {}, e.message),
      h('button', { class: 'przycisk glowny', onclick: () => location.reload() }, 'Spróbuj ponownie')));
  }
  uklad();
}

/* ---------- logowanie ---------- */
function ekranLogowania(komunikatBledu) {
  const bladEl = h('div', { class: 'blad-logowania', role: 'alert' }, komunikatBledu || '');
  const clientId = (stanSerwera && stanSerwera.googleClientId) || KONFIG.GOOGLE_CLIENT_ID;

  const zaloguj = async (przycisk, lokalnyEmail) => {
    bladEl.textContent = '';
    przycisk.disabled = true;
    try {
      let googleToken;
      if (lokalnyEmail) { ustawTokenLokalny(lokalnyEmail); googleToken = 'dev:' + lokalnyEmail; }
      else googleToken = await tokenGoogle({ wybor: true, clientId });
      const w = await api('logowanie', { googleToken });
      ustawSesje(w.sesja);
      zapamietajEmail(w.email);
      await wejdz();
    } catch (e) { bladEl.textContent = e.message; przycisk.disabled = false; }
  };

  const przyciskGoogle = h('button', { class: 'przycisk google', onclick: (e) => zaloguj(e.currentTarget) },
    h('span', { class: 'logo-google', 'aria-hidden': 'true', html: '<svg viewBox="0 0 48 48" width="20" height="20">' +
      '<path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/>' +
      '<path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/>' +
      '<path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.7l7.9-6.1z"/>' +
      '<path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>' }),
    'Zaloguj przez Google');

  const karta = h('div', { class: 'logowanie' },
    h('img', { src: 'logo.png', alt: 'FlexiPower' }),
    h('div', {}, h('h1', {}, 'Protokoły Varmero'), h('p', {}, 'Odbiór protokołów pierwszego uruchomienia, portal Varmero i rozliczenia z OEM.')),
    bladEl, przyciskGoogle,
    h('p', { class: 'drobny' }, 'Zaloguj się firmowym kontem Google i zgódź się na dostęp do Dysku – aplikacja zapisuje protokoły PDF na Dysku i wpisuje odbiory do tabel inwestycji Twoimi uprawnieniami. Jeśli nie masz dostępu, poproś administratora o dodanie Twojego adresu.'));
  wyczysc(korzen, karta);

  if (KONFIG.LOKALNIE) {
    fetch('/api/dev').then((r) => r.json()).then((d) => {
      if (!d.dev) return;
      const pole = h('input', { type: 'email', value: d.email || '', placeholder: 'e-mail (tryb lokalny)' });
      karta.append(h('div', { class: 'dev' }, pole, h('button', { class: 'przycisk drugi', onclick: (e) => zaloguj(e.currentTarget, pole.value.trim()) }, 'Zaloguj lokalnie')));
    }).catch(() => {});
  }
}

/* ---------- układ ---------- */
let obszar, nawigacja, synchroEl;

function uklad() {
  const imie = (S.uzytkownik.imie || S.uzytkownik.email);
  synchroEl = h('span', { class: 'synchro' });
  nawigacja = h('nav', { class: 'nawigacja', 'aria-label': 'Sekcje aplikacji' },
    WIDOKI.filter((w) => !w.admin || czyAdmin()).map((w) => h('a', { href: '#/' + w.id, 'data-widok': w.id }, ikona(w.ikona), w.nazwa)),
    h('div', { class: 'odstep' }),
    h('div', { class: 'wersja' }, 'Wersja ' + KONFIG.WERSJA + ' · serwer ' + (S.wersja || '?')));
  obszar = h('main', { class: 'tresc', id: 'tresc' });
  wyczysc(korzen,
    h('header', { class: 'pasek' },
      h('div', { class: 'marka' }, h('img', { src: 'logo.png', alt: 'FlexiPower' }), h('span', { class: 'kreska' }), h('h1', {}, 'Protokoły Varmero')),
      h('div', { class: 'pasek-prawa' },
        synchroEl,
        h('button', { class: 'przycisk duch maly', title: 'Pobierz aktualne statusy zleceń z portalu Varmero', onclick: odswiezStatusy }, ikona('odswiez'), 'Odśwież statusy'),
        h('span', { class: 'uzytkownik', title: S.uzytkownik.email }, h('span', { class: 'awatar' }, imie.charAt(0).toUpperCase()), imie),
        h('button', { class: 'przycisk duch maly', title: 'Wyloguj', onclick: () => wyloguj() }, ikona('wyloguj')))),
    h('div', { class: 'uklad' }, nawigacja, obszar));
  pokazSynchro(S.konfiguracja && S.konfiguracja.synchronizacja);
  window.addEventListener('hashchange', trasa);
  trasa();
}

export function pokazSynchro(s) {
  if (!synchroEl) return;
  synchroEl.textContent = s && s.czas ? 'Statusy Varmero: ' + dataCzasPL(s.czas) : 'Statusy Varmero: jeszcze nie pobrane';
}

async function odswiezStatusy(e) {
  const b = e.currentTarget;
  b.disabled = true;
  synchroEl.replaceChildren(h('span', { class: 'krecek maly' }), ' Pobieram statusy z Varmero…');
  try {
    const w = await api('varmero.odswiez');
    await wczytajRejestr(true);
    pokazSynchro({ czas: w.czas });
    const zm = w.zmianyStatusow.length;
    komunikat(`Statusy pobrane: ${w.zleceniaVarmero} zleceń uruchomienia` + (w.nowe ? `, nowych: ${w.nowe}` : '') + (zm ? `, zmiany statusu: ${zm}` : ', bez zmian statusu') + '.', 'ok');
    trasa();
  } catch (er) { blad(er); pokazSynchro(S.synchronizacja); }
  b.disabled = false;
}

let licznikTras = 0;
async function trasa() {
  const id = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'pulpit';
  const w = WIDOKI.find((x) => x.id === id && (!x.admin || czyAdmin())) || WIDOKI[0];
  nawigacja.querySelectorAll('a').forEach((a) => a.classList.toggle('aktywny', a.dataset.widok === w.id));
  const moj = ++licznikTras;
  wyczysc(obszar, h('div', { class: 'strona' }, h('div', { class: 'ladowanie', style: { padding: '60px' } }, h('div', { class: 'krecek' }))));
  try {
    const modul = await import(w.modul);
    if (moj !== licznikTras) return;
    const strona = h('div', { class: 'strona' });
    wyczysc(obszar, strona);
    await modul.widok(strona, { nawiguj: (x) => { location.hash = '#/' + x; } });
  } catch (e) {
    if (moj !== licznikTras) return;
    if (e.kod === 'sesja') return;
    wyczysc(obszar, h('div', { class: 'strona' }, h('div', { class: 'uwaga-ramka' }, e.message || String(e))));
    console.error(e);
  }
}

start();

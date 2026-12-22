// Ustawienia administratora: dostęp do Varmero, klucz odczytu skanów, OEM, użytkownicy, historia operacji.
import { api } from './api.js';
import { h, wyczysc, komunikat, blad, znaczek, dataCzasPL, potwierdz } from './ui.js';
import { S, wczytajStart } from './stan.js';

const UKRYTE = '••••••';

export async function widok(el) {
  const u = await api('ustawienia.pobierz');
  const d = { ...u };
  const pole = (nazwa, klucz, opis, atr = {}) => h('label', { class: 'pole' + (atr.szerokie ? ' szerokie' : '') }, h('span', {}, nazwa),
    h('input', { value: d[klucz] || '', oninput: (e) => { d[klucz] = e.target.value; }, ...atr, szerokie: null }), opis ? h('small', {}, opis) : null);
  const tajne = (nazwa, klucz, opis) => h('label', { class: 'pole' }, h('span', {}, nazwa, d[klucz] === UKRYTE ? znaczek('zapisane', 'ok') : znaczek('brak', 'uwaga')),
    h('input', { type: 'password', autocomplete: 'new-password', placeholder: d[klucz] === UKRYTE ? 'zapisane – wpisz nowe, żeby zmienić' : 'wpisz', oninput: (e) => { d[klucz] = e.target.value || (u[klucz] ? UKRYTE : ''); } }),
    h('small', {}, opis));
  const k = u.konfiguracja || {};
  const wynikTestu = h('div');
  const uzytkownicyBox = h('div'), historiaBox = h('div');

  el.append(
    h('div', { class: 'strona-naglowek' }, h('div', {}, h('h2', {}, 'Ustawienia administratora'),
      h('p', {}, 'Administrator główny: ' + (u.wlasciciel || '–') + '. Hasła i klucze są przechowywane tylko na serwerze (zaszyfrowane) – tu można je wpisać lub zmienić, ale nie odczytać.'))),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('h3', {}, 'Stan konfiguracji')),
      h('div', { class: 'karta-tresc wiersz-akcji' },
        znaczek('Varmero: ' + (k.varmero ? 'dane logowania wpisane' : 'brak danych logowania'), k.varmero ? 'ok' : 'blad'),
        znaczek('Folder na protokoły: ' + (k.folder ? 'ustawiony' : 'brak'), k.folder ? 'ok' : 'blad'),
        znaczek('Odczyt skanów (Claude): ' + (k.odczytSkanow ? 'włączony' : 'wyłączony'), k.odczytSkanow ? 'ok' : 'uwaga'),
        znaczek('Ostatnia synchronizacja: ' + (k.synchronizacja ? dataCzasPL(k.synchronizacja.czas) : 'jeszcze nie było'), k.synchronizacja ? 'ok' : 'uwaga'),
        k.kluczSerwera ? null : znaczek('Serwer bez klucza szyfrującego (KLUCZ_GLOWNY)', 'blad'))),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Portal Varmero'), h('p', {}, 'Konto, na którym są zlecenia pierwszych uruchomień (to samo, którego używają instalatorzy i podwykonawca).'))),
      h('div', { class: 'karta-tresc' },
        h('div', { class: 'pola' },
          pole('Login (e-mail) do serwis.varmero.pl', 'VARMERO_EMAIL'),
          tajne('Hasło do serwis.varmero.pl', 'VARMERO_PASSWORD', 'Po zmianie hasła w portalu wpisz je tutaj.')),
        h('div', { class: 'wiersz-akcji', style: { marginTop: '12px' } },
          h('button', { class: 'przycisk drugi', onclick: async (e) => {
            e.target.disabled = true;
            try { await zapisz(); const r = await api('ustawienia.testVarmero'); wyczysc(wynikTestu, h('div', { class: 'wynik ok' }, `Połączenie z Varmero działa – na koncie jest ${r.zlecenStartowych} zleceń pierwszego uruchomienia.`)); }
            catch (er) { wyczysc(wynikTestu, h('div', { class: 'wynik blad' }, er.message)); }
            e.target.disabled = false;
          } }, 'Zapisz i sprawdź połączenie')),
        wynikTestu)),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Odczyt skanów (Claude API)'), h('p', {}, 'Skany protokołów są wysyłane do Anthropic (Claude) w celu odczytu pisma ręcznego – zgoda z 22.12.2026. Domyślnie Claude Haiku 5.5 (ok. 0,01 zł za protokół), „Przeczytaj dokładniej” – Claude Opus 5.5 (ok. 0,30–0,50 zł).'))),
      h('div', { class: 'karta-tresc' }, h('div', { class: 'pola' }, tajne('Klucz Claude API', 'ANTHROPIC_API_KEY', 'Klucz z console.anthropic.com (konto firmowe). Bez klucza aplikacja działa z kontrolą ręczną.')))),
    h('div', { class: 'karta' },
      h('div', { class: 'karta-tytul' }, h('h3', {}, 'OEM Energy i wiadomości')),
      h('div', { class: 'karta-tresc' }, h('div', { class: 'pola' },
        pole('E-mail osoby weryfikującej w OEM', 'OEM_EMAIL', 'Odbiorca szkicu wiadomości z zestawieniem.'),
        pole('Imię i nazwisko osoby w OEM', 'OEM_OSOBA'),
        pole('Podpis nadawcy w wiadomości', 'NADAWCA_NAZWA', 'np. imię i nazwisko osoby z biura'),
        pole('Notatka w Varmero (domyślna)', 'NOTATKA', 'Zgodnie z procedurą: „brak uwag”.'),
        pole('Notatka wewnętrzna w Varmero (domyślna)', 'NOTATKA_WEWN'),
        pole('Folder na protokoły PDF (link do folderu na Dysku Google)', 'FOLDER_ID', 'Np. folder na dysku współdzielonym. Protokoły trafiają do <folder>/<inwestycja>/<adres>/, chyba że inwestycja ma własny folder. Każdy pracownik musi mieć do niego prawo edycji.', { szerokie: true })))),
    h('div', { class: 'wiersz-akcji', style: { margin: '16px 0 24px' } }, h('button', { class: 'przycisk glowny', onclick: async () => { try { await zapisz(); komunikat('Zapisano ustawienia.', 'ok'); } catch (e) { blad(e); } } }, 'Zapisz ustawienia')),
    h('div', { class: 'karta' }, h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Użytkownicy'), h('p', {}, 'Tylko osoby z tej listy mogą zalogować się do aplikacji (firmowym kontem Google).'))), uzytkownicyBox),
    h('div', { class: 'karta' }, h('div', { class: 'karta-tytul' }, h('div', {}, h('h3', {}, 'Historia operacji'), h('p', {}, 'Ostatnie 300 operacji: kto, co i kiedy zrobił.'))), historiaBox));

  async function zapisz() {
    const doZapisu = {};
    ['VARMERO_EMAIL', 'VARMERO_PASSWORD', 'ANTHROPIC_API_KEY', 'OEM_EMAIL', 'OEM_OSOBA', 'NADAWCA_NAZWA', 'NOTATKA', 'NOTATKA_WEWN', 'FOLDER_ID'].forEach((x) => {
      if (d[x] !== u[x]) doZapisu[x] = d[x];
    });
    if (!Object.keys(doZapisu).length) return;
    await api('ustawienia.zapisz', doZapisu);
    Object.assign(u, doZapisu);
    ['VARMERO_PASSWORD', 'ANTHROPIC_API_KEY'].forEach((x) => { if (doZapisu[x]) { u[x] = UKRYTE; d[x] = UKRYTE; } });
    await wczytajStart();
  }

  async function uzytkownicy() {
    const r = await api('uzytkownicy.lista');
    const nowy = { email: '', rola: 'pracownik' };
    wyczysc(uzytkownicyBox, h('div', { class: 'tabela-kontener' }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, h('th', {}, 'E-mail'), h('th', {}, 'Rola'), h('th', {}, 'Stan'), h('th', {}, ''))),
      h('tbody', {},
        h('tr', {}, h('td', {}, r.wlasciciel), h('td', {}, 'administrator (właściciel serwera)'), h('td', {}, znaczek('aktywny', 'ok')), h('td', {})),
        r.lista.map((x) => h('tr', {},
          h('td', {}, x.email), h('td', {}, x.rola === 'admin' ? 'administrator' : 'pracownik'),
          h('td', {}, x.aktywny ? znaczek('aktywny', 'ok') : znaczek('wyłączony')),
          h('td', { class: 'wasko' },
            h('button', { class: 'przycisk duch maly', onclick: async () => { try { await api('uzytkownicy.zapisz', { ...x, aktywny: !x.aktywny }); uzytkownicy(); } catch (e) { blad(e); } } }, x.aktywny ? 'Wyłącz' : 'Włącz'),
            h('button', { class: 'przycisk duch maly niebezpieczny', onclick: async () => { if (await potwierdz('Usunąć dostęp?', `${x.email} straci dostęp do aplikacji.`, { tak: 'Usuń' })) { try { await api('uzytkownicy.usun', { email: x.email }); uzytkownicy(); } catch (e) { blad(e); } } } }, 'Usuń'))))))),
      h('div', { class: 'karta-tresc wiersz-akcji' },
        h('input', { type: 'email', placeholder: 'adres@flexipowergroup.pl', style: { height: '38px', padding: '0 10px', border: '1px solid var(--linia-mocna)', borderRadius: '8px', minWidth: '280px' }, oninput: (e) => { nowy.email = e.target.value; } }),
        h('select', { style: { height: '38px', borderRadius: '8px', border: '1px solid var(--linia-mocna)' }, onchange: (e) => { nowy.rola = e.target.value; } }, h('option', { value: 'pracownik' }, 'pracownik'), h('option', { value: 'admin' }, 'administrator')),
        h('button', { class: 'przycisk drugi', onclick: async () => { try { await api('uzytkownicy.zapisz', nowy); komunikat('Dodano ' + nowy.email, 'ok'); uzytkownicy(); } catch (e) { blad(e); } } }, 'Dodaj użytkownika')));
  }

  async function historia() {
    const lista = await api('historia', { ile: 300 });
    wyczysc(historiaBox, h('div', { class: 'tabela-kontener', style: { maxHeight: '420px' } }, h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Kiedy'), h('th', {}, 'Kto'), h('th', {}, 'Co'), h('th', {}, 'Obiekt'), h('th', {}, 'Wynik'), h('th', {}, 'Szczegóły'))),
      h('tbody', {}, lista.map((x) => h('tr', {},
        h('td', { class: 'wasko' }, dataCzasPL(x.czas)), h('td', {}, x.kto), h('td', {}, x.akcja), h('td', { class: 'drugorzedny' }, x.obiekt),
        h('td', {}, znaczek(x.wynik, x.wynik === 'ok' ? 'ok' : /błąd|odmowa/.test(x.wynik) ? 'blad' : 'uwaga')),
        h('td', { class: 'drugorzedny', style: { maxWidth: '420px', overflowWrap: 'anywhere' } }, String(x.szczegoly || '').slice(0, 300))))))));
  }

  uzytkownicy().catch(blad);
  historia().catch(blad);
}

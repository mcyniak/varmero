/**
 * Portal serwis.varmero.pl – klient jego WEWNĘTRZNEGO API (moje.varmero.pl/api-client, /api-device).
 *
 * To nie jest oficjalne, dokumentowane API – to te same zapytania, które wysyła strona portalu
 * (ustalone 22.12.2026 na podstawie ruchu sieciowego i kodu strony). Producent może je zmienić
 * bez uprzedzenia; wtedy aplikacja pokaże błąd zamiast zgadywać.
 *
 * Login i hasło konta Varmero są w ustawieniach (zaszyfrowane): VARMERO_EMAIL / VARMERO_PASSWORD.
 */
import { KONFIG, STATUSY_VARMERO } from './konfig.js';
import { pobierz } from './kontekst.js';
import { BladAplikacji, bezpiecznyJSON, rozbijAdres, normalizujNumer, zgodnoscAdresow } from './narzedzia.js';
import { ustawienie, pamiecPobierz, pamiecZapisz, pamiecUsun, zaszyfruj, odszyfruj } from './baza.js';

const POLA_URZADZENIA = ['id', 'serialNumber', 'name', 'deviceTypeKey', 'deviceStatusKey',
  'monitoringConsent', 'remoteAccessConsent', 'isWarrantyActive', 'warrantyStartDate', 'timestamps', 'deviceDateOfChange'];

export async function zapomnijTokenVarmero() {
  await pamiecUsun('varmero_token');
}

export async function tokenVarmero(wymusNowy) {
  if (!wymusNowy) {
    const t = await pamiecPobierz('varmero_token');
    if (t) { const jawny = await odszyfruj(t).catch(() => ''); if (jawny) return jawny; }
  }
  const email = await ustawienie('VARMERO_EMAIL'), haslo = await ustawienie('VARMERO_PASSWORD');
  if (!email || !haslo) throw new BladAplikacji('Brak danych logowania do Varmero. Administrator musi je wpisać w ustawieniach.', 'brak_konfiguracji');
  const odp = await pobierz(KONFIG.VARMERO_KLIENT + 'User/Login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password: haslo })
  });
  const j = bezpiecznyJSON(await odp.text(), {}) || {};
  if (odp.status !== 200 || !j.succeeded || !j.token) {
    throw new BladAplikacji('Nie udało się zalogować do portalu Varmero. Sprawdź login i hasło w ustawieniach administratora.', 'varmero_logowanie');
  }
  await pamiecZapisz('varmero_token', await zaszyfruj(j.token), 5 * 3600);   // token portalu jest ważny 6 h
  return j.token;
}

export function urlVarmero(baza, sciezka, parametry) {
  let url = baza + sciezka;
  if (parametry) {
    const q = Object.keys(parametry).filter((k) => parametry[k] !== '' && parametry[k] != null)
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(parametry[k]));
    if (q.length) url += '?' + q.join('&');
  }
  return url;
}

/** Jedno zapytanie do portalu; przy 401 loguje się ponownie (raz). */
async function zapytanieVarmero(metoda, url, opcje = {}) {
  for (let proba = 0; proba < 2; proba++) {
    const init = { method: metoda, headers: { Authorization: 'Bearer ' + await tokenVarmero(proba > 0), Accept: 'application/json' } };
    if (opcje.json !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opcje.json); }
    if (opcje.formularz) {
      const fd = new FormData();
      Object.entries(opcje.formularz).forEach(([k, v]) => { if (v instanceof Blob) fd.append(k, v, 'blob'); else fd.append(k, String(v)); });
      init.body = fd;
    }
    const odp = await pobierz(url, init);
    const kod = odp.status;
    if (kod === 401 && proba === 0) continue;
    if (opcje.bajty) {
      if (kod !== 200) throw new BladAplikacji('Portal Varmero nie oddał pliku (kod ' + kod + ').', 'varmero');
      return new Uint8Array(await odp.arrayBuffer());
    }
    const tekst = await odp.text();
    if (kod < 200 || kod >= 300) {
      console.error('Varmero ' + metoda + ' ' + url.split('?')[0] + ' -> ' + kod + ': ' + String(tekst).slice(0, 500));
      throw new BladAplikacji('Portal Varmero odrzucił zapytanie (kod ' + kod + '). Spróbuj ponownie za chwilę.', 'varmero', { kod, tresc: String(tekst).slice(0, 300) });
    }
    return bezpiecznyJSON(tekst, null);
  }
  throw new BladAplikacji('Nie udało się zalogować do portalu Varmero.', 'varmero_logowanie');
}

/** Jedna strona listy zleceń (Urządzenia → Serwis). */
export async function listaZlecenVarmero(filtry, strona) {
  const p = { Page: strona || 1, PageLength: KONFIG.VARMERO_STRONA, OrderBy: 'CreationDate', OrderDirection: 'desc', ...(filtry || {}) };
  const j = await zapytanieVarmero('GET', urlVarmero(KONFIG.VARMERO_KLIENT, 'Task/GetListForCurrentUser', p)) || {};
  return { razem: j.total || 0, zlecenia: j.data || [] };
}

/** Wykonuje zadania asynchroniczne po kilka naraz (Workers: do 6 połączeń jednocześnie). */
export async function poKilka(lista, ile, fn) {
  const wyniki = new Array(lista.length);
  for (let i = 0; i < lista.length; i += ile) {
    const porcja = await Promise.all(lista.slice(i, i + ile).map((x, j) => fn(x, i + j)));
    porcja.forEach((w, j) => { wyniki[i + j] = w; });
  }
  return wyniki;
}

/** Wszystkie zlecenia konta (kolejne strony pobierane równolegle). */
export async function wszystkieZleceniaVarmero() {
  const pierwsza = await listaZlecenVarmero({}, 1);
  let wynik = pierwsza.zlecenia.slice();
  const stron = Math.ceil(pierwsza.razem / KONFIG.VARMERO_STRONA);
  const numery = [];
  for (let s = 2; s <= stron; s++) numery.push(s);
  const strony = await poKilka(numery, 6, (s) => listaZlecenVarmero({}, s));
  strony.forEach((s) => { wynik = wynik.concat(s.zlecenia); });
  // usuwamy duplikaty (lista może się przesunąć, gdy w trakcie pobierania przybędzie zlecenie)
  const widziane = new Set();
  return wynik.filter((z) => { if (widziane.has(z.id)) return false; widziane.add(z.id); return true; });
}

/** Zlecenie po numerze (np. U/2026/01/02/3) – świeży stan prosto z portalu. */
export async function zlecenieWgNumeru(numer) {
  const l = (await listaZlecenVarmero({ SystemNumber: numer }, 1)).zlecenia;
  return l.find((z) => z.systemNumber === numer) || null;
}

/**
 * Kandydaci zleceń do protokołu. Szukamy po numerach seryjnych (najpewniejsze),
 * a potem po miejscowości/ulicy i numerze domu.
 */
export async function szukajZlecenVarmero(wskazowki) {
  const znalezione = new Map();
  const juzPytano = new Map();   // te same filtry w jednym wyszukiwaniu – jedno zapytanie
  const lista = (filtry, strona) => {
    const k = JSON.stringify([filtry, strona || 1]);
    if (!juzPytano.has(k)) juzPytano.set(k, listaZlecenVarmero(filtry, strona));
    return juzPytano.get(k);
  };
  function dodaj(l, powod) {
    l.forEach((z) => {
      if (!znalezione.has(z.id)) znalezione.set(z.id, { zlecenie: z, powody: [] });
      const p = znalezione.get(z.id).powody;
      if (p.indexOf(powod) < 0) p.push(powod);
    });
  }
  // Filtry portalu: „zawiera”, bez rozróżniania wielkości liter, ALE z rozróżnianiem polskich znaków.
  async function poNumerzeSeryjnym(sn, pole, powod) {
    sn = String(sn || '').replace(/\s+/g, '');
    if (sn.length < 5) return;
    let l = (await lista({ [pole]: sn }, 1)).zlecenia;
    if (!l.length && sn.length >= 8) {   // odczyt z pisma mógł pomylić jedną cyfrę – szukamy po fragmentach
      l = (await lista({ [pole]: sn.slice(0, 6) }, 1)).zlecenia.concat((await lista({ [pole]: sn.slice(-6) }, 1)).zlecenia);
      powod += ' (fragment)';
    }
    if (l.length <= 10) dodaj(l, powod);
  }
  for (const sn of wskazowki.snWewn || []) await poNumerzeSeryjnym(sn, 'DeviceSerialNumber', 'numer seryjny boxa');
  for (const sn of wskazowki.snZewn || []) await poNumerzeSeryjnym(sn, 'OutdoorUnitSerialNumber', 'numer seryjny jednostki zewnętrznej');

  for (const a of wskazowki.adresy || []) {
    const r = rozbijAdres(a);
    if (!r.numer) continue;
    const pasuje = (z) => {
      const ad = z.address || {};
      return normalizujNumer(ad.houseNumber) === r.numer &&
        (zgodnoscAdresow(ad.city + ' ' + ad.street + ' ' + ad.houseNumber, a) >= 0.5 ||
         zgodnoscAdresow(ad.street + ' ' + ad.houseNumber, a) >= 0.99);
    };
    // słowa w oryginalnej pisowni (z ogonkami), najdłuższe najpierw
    const slowa = String(a).split(/[^A-Za-zÀ-ž]+/).filter((s) => s.length >= 3 && !/^(ul|gm|gmina|pdf|protok)/i.test(s))
      .sort((x, y) => y.length - x.length).slice(0, 3);
    const przed = znalezione.size;
    for (const s of slowa) {
      const [ul, m] = await Promise.all([lista({ Street: s, HouseNumber: r.numer }, 1), lista({ City: s, HouseNumber: r.numer }, 1)]);
      dodaj(ul.zlecenia.filter(pasuje), 'adres');
      dodaj(m.zlecenia.filter(pasuje), 'adres');
    }
    if (znalezione.size === przed) {
      // pisownia bez polskich znaków – przeglądamy zlecenia z tym numerem domu (do 6 stron)
      for (let s = 1; s <= 6; s++) {
        const str = await lista({ HouseNumber: r.numer }, s);
        dodaj(str.zlecenia.filter(pasuje), 'adres');
        if (s * KONFIG.VARMERO_STRONA >= str.razem) break;
      }
    }
  }
  return [...znalezione.values()];
}

/** Urządzenie (model, zgody, ostatni kontakt z chmurą). Hasła serwisowe są odrzucane. */
export async function urzadzenieVarmero(deviceId) {
  const d = await zapytanieVarmero('GET', urlVarmero(KONFIG.VARMERO_URZADZENIA, 'Device/Get', { id: deviceId })) || {};
  return oczyscUrzadzenie(d);
}

export function oczyscUrzadzenie(d) {
  const czysty = {};
  POLA_URZADZENIA.forEach((k) => { czysty[k] = d[k]; });
  czysty.ostatniKontakt = ostatniKontaktUrzadzenia(d);
  return czysty;
}

/** Najświeższy znacznik czasu danych z pompy (sekundy Unix w `timestamps`) jako ISO, albo ''. */
export function ostatniKontaktUrzadzenia(d) {
  let maks = 0;
  Object.keys((d && d.timestamps) || {}).forEach((k) => {
    const v = parseInt(d.timestamps[k], 10);
    if (v > maks && v < 4102444800) maks = v;
  });
  return maks ? new Date(maks * 1000).toISOString() : '';
}

/** Czy pompa wysyła dane do chmury Varmero (czyli jest w Internecie). */
export function ocenInternet(ostatniKontaktISO) {
  if (!ostatniKontaktISO) return 'nie';
  const dni = (Date.now() - new Date(ostatniKontaktISO).getTime()) / 86400000;
  return dni <= KONFIG.INTERNET_DNI ? 'tak' : 'nie';
}

/** Dane rejestracji instalacji (imię i nazwisko użytkownika, adres instalacji). */
export async function rejestracjaVarmero(deviceId) {
  const j = await zapytanieVarmero('GET', urlVarmero(KONFIG.VARMERO_URZADZENIA, 'DeviceRegistration/GetList', { Page: 1, PageLength: 5, SearchValue: deviceId }));
  return rejestracjaZOdpowiedzi(j, deviceId);
}

export function rejestracjaZOdpowiedzi(j, deviceId) {
  const r = ((j && j.data) || []).find((x) => x.deviceId === deviceId);
  if (!r) return null;
  return {
    klient: [r.firstName, r.lastName].filter(Boolean).join(' '),
    adres: r.installationAddress || null,
    dataInstalacji: r.installationDateTime || '',
    status: r.deviceRegistrationStatusKey || ''
  };
}

/** Wysyła plik do zlecenia (tak jak portal: start, porcje po 5 MB, zakończenie). Zwraca id pliku. */
export async function wyslijPlikDoZleceniaVarmero(taskId, nazwaPliku, bajty) {
  const porcji = Math.max(1, Math.ceil(bajty.length / KONFIG.VARMERO_PORCJA));
  const start = await zapytanieVarmero('POST', KONFIG.VARMERO_KLIENT + 'File/InitUpload', {
    formularz: { originalName: nazwaPliku, totalChunks: String(porcji), taskId }
  });
  if (!start || !start.id) throw new BladAplikacji('Portal Varmero nie przyjął pliku (brak identyfikatora).', 'varmero');
  for (let i = 0; i < porcji; i++) {
    const kawalek = bajty.slice(i * KONFIG.VARMERO_PORCJA, (i + 1) * KONFIG.VARMERO_PORCJA);
    const w = await zapytanieVarmero('POST', KONFIG.VARMERO_KLIENT + 'File/UploadChunk', {
      formularz: { chunkIndex: String(i), file: new Blob([kawalek], { type: 'application/octet-stream' }), fileId: start.id }
    });
    if (w && w.message === 'InternalServerError') throw new BladAplikacji('Portal Varmero zgłosił błąd przy przesyłaniu pliku.', 'varmero');
  }
  await zapytanieVarmero('POST', KONFIG.VARMERO_KLIENT + 'File/UploadFinish', { formularz: { fileId: start.id } });
  return start.id;
}

/** „Uruchomiono poprawnie” – dokładnie to, co wysyła portal po kliknięciu przycisku. */
export function zakonczUruchomienieVarmero(taskId, notatka, notatkaWewn) {
  return zapytanieVarmero('POST', KONFIG.VARMERO_KLIENT + 'Task/Update', {
    json: {
      id: taskId, taskStatusKey: 'ts_completed', notes: notatka, internalNotes: notatkaWewn,
      installationStatusKey: 'launched_permanently', remoteService: false
    }
  });
}

/** Zgody użytkownika na monitorowanie i zdalny dostęp (portal ustawia je przy zakończeniu). */
export function ustawZgodyVarmero(deviceId, monitorowanie, zdalnyDostep) {
  return zapytanieVarmero('POST', KONFIG.VARMERO_URZADZENIA + 'Device/SetDeviceConsent', {
    json: { deviceId, monitoringConsent: !!monitorowanie, remoteAccessConsent: !!zdalnyDostep }
  });
}

/** Pobranie pliku dołączonego w portalu (np. protokołu dodanego przez podwykonawcę). */
export function pobierzPlikVarmero(link) {
  if (!/^https:\/\/moje\.varmero\.pl\/api-client\/api\/File\/Download\?id=[\w-]+$/.test(String(link))) {
    throw new BladAplikacji('Nieprawidłowy adres pliku Varmero.', 'zle_dane');
  }
  return zapytanieVarmero('GET', link, { bajty: true });
}

/** Surowe zapytanie GET (synchronizacja: wiele urządzeń naraz). */
export async function pobierzJsonVarmero(url, token) {
  const odp = await pobierz(url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
  return odp.status === 200 ? bezpiecznyJSON(await odp.text(), null) : null;
}

/** Skrót zlecenia do pokazania w aplikacji (bez zbędnych pól). */
export function skrotZlecenia(z) {
  const a = z.address || {};
  const komentarze = (z.comments || []).map((c) => bezpiecznyJSON(c, { content: String(c) }));
  return {
    taskId: z.id, nrZlecenia: z.systemNumber, typ: z.taskTypeKey, status: z.taskStatusKey,
    statusNazwa: STATUSY_VARMERO[z.taskStatusKey] || z.taskStatusKey,
    deviceId: z.deviceId, snWewn: z.deviceSerialNumber || '', snZewn: z.outdoorUnitSerialNumber || '',
    gmina: String(a.city || '').trim(), ulica: String(a.street || '').trim(), nrDomu: String(a.houseNumber || '').trim(),
    kodPocztowy: a.postCode || '', wojewodztwo: a.voivodeship || '',
    adres: [String(a.street || '').trim(), String(a.houseNumber || '').trim()].filter(Boolean).join(' '),
    pliki: (z.files || []).map((f) => ({ nazwa: f.fileName, kiedy: f.creationDate, kto: f.whoCreated, link: f.downloadLink })),
    notatka: z.notes || '', notatkaWewn: z.internalNotes || '',
    komentarze, kodOem: z.repairCodes || '', dataZamkniecia: z.closingDate || '',
    utworzono: z.creationDate, zmieniono: z.dateOfChange, zmienil: z.whoChanged
  };
}

// Atrapy usług zewnętrznych do pracy lokalnej i testów (podstawiane jako env.ATRAPA_FETCH):
//  - portal Varmero (na migawce zleceń; zapisy NIGDY nie wychodzą do prawdziwego portalu),
//  - Claude API (odczyt z pliku wzorcowego dla znanego skanu),
//  - Google: tokeninfo (logowanie „dev:email”), Sheets (pliki JSON), Drive (katalog na dysku).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function odpowiedz(status, tresc, typ = 'application/json') {
  const cialo = tresc instanceof Uint8Array || typeof tresc === 'string' ? tresc : JSON.stringify(tresc);
  return new Response(status === 204 ? null : cialo, { status, headers: { 'content-type': typ } });
}

const naglowek = (init, nazwa) => new Headers((init && init.headers) || {}).get(nazwa) || '';
const tekstCiala = async (init) => (!init || init.body == null ? '' : typeof init.body === 'string' ? init.body : new Response(init.body).text());

/* ---------- Varmero ---------- */

const FILTRY = {
  DeviceSerialNumber: (z) => z.deviceSerialNumber, OutdoorUnitSerialNumber: (z) => z.outdoorUnitSerialNumber,
  SystemNumber: (z) => z.systemNumber, City: (z) => z.address?.city, Street: (z) => z.address?.street,
  HouseNumber: (z) => z.address?.houseNumber, PostCode: (z) => z.address?.postCode
};

/**
 * Atrapa portalu Varmero. zlecenia = tablica jak z Task/GetListForCurrentUser, urzadzenia = { deviceId: {...} }.
 * dziennikZapisow dostaje każdą operację zmieniającą dane (InitUpload, UploadChunk, …, Task/Update).
 */
export function atrapaVarmero({ zlecenia, urzadzenia = {}, rejestracje = {}, pliki = {}, dziennikZapisow = [] }) {
  const stan = { zlecenia: JSON.parse(JSON.stringify(zlecenia)), wysylane: {} };
  function urzadzenie(id) {
    if (urzadzenia[id]) return urzadzenia[id];
    const h = crypto.createHash('md5').update(String(id)).digest()[0];
    const z = stan.zlecenia.find((x) => x.deviceId === id) || {};
    const online = h % 7 !== 0;
    return {
      id, serialNumber: z.deviceSerialNumber, name: ['VPM9008', 'VPM9012', 'VPM9020'][h % 3], deviceTypeKey: 'eBox(GR)',
      monitoringConsent: online, remoteAccessConsent: online,
      timestamps: online ? { statuses_sens: String(Math.floor(Date.now() / 1000) - 600) } : {}
    };
  }
  function rejestracja(id) {
    if (rejestracje[id]) return rejestracje[id];
    const z = stan.zlecenia.find((x) => x.deviceId === id) || {};
    return { firstName: 'Klient', lastName: 'Testowy ' + String(z.systemNumber || id).slice(-4), deviceId: id, installationAddress: z.address, deviceRegistrationStatusKey: 'completed' };
  }
  return async function (url, init = {}) {
    if (!/^https:\/\/moje\.varmero\.pl\//.test(url)) return null;
    const u = new URL(url);
    const sciezka = u.pathname.replace(/^\/api-(client|device)\/api\//, '');
    const q = Object.fromEntries(u.searchParams);
    if (sciezka === 'User/Login') return odpowiedz(200, { succeeded: true, token: 'atrapa-' + Date.now() });
    if (!/^Bearer atrapa-/.test(naglowek(init, 'authorization'))) return odpowiedz(401, { message: 'Unauthorized' });
    if (sciezka === 'Task/GetListForCurrentUser') {
      const dl = +q.PageLength;
      if (!(dl >= 5 && dl <= 25)) return odpowiedz(400, { errors: { PageLength: ['The field PageLength must be between 5 and 25.'] } });
      let l = stan.zlecenia;
      for (const [k, f] of Object.entries(FILTRY)) if (q[k]) l = l.filter((x) => String(f(x) || '').toLowerCase().includes(q[k].toLowerCase()));
      if (q.TaskStatusKey) l = l.filter((x) => x.taskStatusKey === q.TaskStatusKey);
      if (q.TaskTypeKey) l = l.filter((x) => x.taskTypeKey === q.TaskTypeKey);
      l = l.slice().sort((a, b) => String(b.creationDate).localeCompare(String(a.creationDate)));
      const s = (+q.Page || 1) - 1;
      return odpowiedz(200, { total: l.length, data: l.slice(s * dl, s * dl + dl), succeeded: true });
    }
    if (sciezka === 'Device/Get') return odpowiedz(200, urzadzenie(q.id));
    if (sciezka === 'DeviceRegistration/GetList') return odpowiedz(200, { total: 1, data: [rejestracja(q.SearchValue)], succeeded: true });
    if (sciezka === 'File/Download') {
      const p = pliki[q.id];
      return p ? odpowiedz(200, new Uint8Array(fs.readFileSync(p)), 'application/pdf') : odpowiedz(404, '');
    }
    // ---- zapisy: tylko w pamięci atrapy ----
    const fd = init.body instanceof FormData ? init.body : null;
    if (sciezka === 'File/InitUpload') {
      const id = 'plik-' + crypto.randomBytes(6).toString('hex');
      stan.wysylane[id] = { nazwa: fd.get('originalName'), taskId: fd.get('taskId'), porcji: +fd.get('totalChunks'), bajty: 0 };
      dziennikZapisow.push({ akcja: 'InitUpload', originalName: fd.get('originalName'), totalChunks: fd.get('totalChunks'), taskId: fd.get('taskId') });
      return odpowiedz(200, { id, succeeded: true });
    }
    if (sciezka === 'File/UploadChunk') {
      const w = stan.wysylane[fd.get('fileId')];
      if (!w) return odpowiedz(400, { message: 'BadRequest' });
      w.bajty += (await fd.get('file').arrayBuffer()).byteLength;
      dziennikZapisow.push({ akcja: 'UploadChunk', fileId: fd.get('fileId'), chunkIndex: fd.get('chunkIndex'), bajty: w.bajty });
      return odpowiedz(200, { succeeded: true });
    }
    if (sciezka === 'File/UploadFinish') {
      const w = stan.wysylane[fd.get('fileId')];
      const t = w && stan.zlecenia.find((x) => x.id === w.taskId);
      if (t) t.files = (t.files || []).concat([{ fileName: w.nazwa, creationDate: new Date().toISOString(), whoCreated: 'atrapa', mimeType: 'application/pdf', downloadLink: '' }]);
      dziennikZapisow.push({ akcja: 'UploadFinish', fileId: fd.get('fileId') });
      return odpowiedz(200, { succeeded: true });
    }
    if (sciezka === 'Task/Update') {
      const b = JSON.parse(await tekstCiala(init));
      const t = stan.zlecenia.find((x) => x.id === b.id);
      if (!t) return odpowiedz(404, { message: 'NotFound' });
      Object.assign(t, { taskStatusKey: b.taskStatusKey, notes: b.notes, internalNotes: b.internalNotes, dateOfChange: new Date().toISOString() });
      dziennikZapisow.push({ akcja: 'Task/Update', ...b });
      return odpowiedz(200, { succeeded: true });
    }
    if (sciezka === 'Device/SetDeviceConsent') {
      dziennikZapisow.push({ akcja: 'SetDeviceConsent', ...JSON.parse(await tekstCiala(init)) });
      return odpowiedz(200, { succeeded: true });
    }
    return odpowiedz(404, { message: 'Atrapa: nieznana ścieżka ' + sciezka });
  };
}

/* ---------- Google: logowanie ---------- */

const ZAKRESY_GOOGLE = 'openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive';

/** Atrapa tokeninfo: token „dev:email@domena” (tylko lokalnie i w testach). */
export function atrapaTokeninfo(clientId, { zakresy = ZAKRESY_GOOGLE } = {}) {
  return async function (url) {
    if (!url.startsWith('https://oauth2.googleapis.com/tokeninfo?access_token=')) return null;
    const token = decodeURIComponent(url.split('access_token=')[1]);
    if (!token.startsWith('dev:')) return odpowiedz(400, { error: 'invalid_token' });
    const email = token.slice(4);
    return odpowiedz(200, { aud: clientId, azp: clientId, email, email_verified: 'true', expires_in: '3599', scope: zakresy });
  };
}

/* ---------- Claude ---------- */

/** Atrapa Claude API: odpowiedź z katalogu odczytów wzorcowych (<sha256 pliku>.json). */
export function atrapaClaude(katalogOdczytow, dziennik = []) {
  return async function (url, init) {
    if (url !== 'https://api.anthropic.com/v1/messages') return null;
    const cialo = JSON.parse(await tekstCiala(init));
    const doc = cialo.messages[0].content.find((c) => c.type === 'document');
    const hash = crypto.createHash('sha256').update(Buffer.from(doc.source.data, 'base64')).digest('hex');
    dziennik.push({ model: cialo.model, hash });
    const plik = path.join(katalogOdczytow, hash + '.json');
    const odczyt = fs.existsSync(plik) ? JSON.parse(fs.readFileSync(plik, 'utf8')) : pustyOdczyt();
    return odpowiedz(200, { stop_reason: 'end_turn', model: cialo.model, content: [{ type: 'text', text: JSON.stringify(odczyt) }], usage: { input_tokens: 9000, output_tokens: 1500 } });
  };
}

function pustyOdczyt() {
  const pole = { wartosc: null, pewnosc: 'nieczytelne', strona: null };
  const k = { stan: 'niejasne', strona: null };
  const tn = { odpowiedz: 'niejasne', strona: null };
  return {
    strony: [{ numer: 1, rodzaj: 'inna', kod_wzoru: null, czytelnosc: 'nieczytelna' }],
    klient: pole, telefon: pole, email: pole, kod_pocztowy: pole, miejscowosc: pole, ulica_nr: pole,
    jednostka_zewnetrzna: { VPM9008: k, VPM9012: k, VPM9020: k }, numery_seryjne_zewnetrzne: [],
    jednostka_wewnetrzna: { eBOX: k, kBOX: k, hBOX: k }, numer_seryjny_wewnetrzny: pole,
    czynnik: { woda: k, glikol: k }, punkt_zamarzania: pole, tryby: { co: k, cwu: k, chlodzenie: k },
    konfiguracja_liczba_zaznaczen: 0, lista_kontrolna: [], pomiary_napiec: { wpisane: false, wartosci: null, strona: null },
    uwagi: pole, uwagi_brak_internetu: false, data_przekazania: pole, przekazanie_tak_nie: tn,
    podpis_uzytkownika: { stan: 'niejasne', strona: null }, podpis_serwisu: { stan: 'niejasne', strona: null }, podpis_serwisu_tekst: pole,
    zgody: { zdalny_dostep: tn, monitorowanie: tn, email: tn, sms: tn, push: tn, marketing: tn },
    ankieta_data_miejsce: pole, podpis_ankiety: { stan: 'niejasne', strona: null },
    inne_uwagi_czytajacego: 'Atrapa: brak odczytu wzorcowego dla tego pliku.'
  };
}

/* ---------- Google Sheets i Drive ---------- */

function numerKol(l) { let n = 0; for (const ch of l) n = n * 26 + ch.charCodeAt(0) - 64; return n; }

function parsujZakres(z) {
  const m = /^(?:'((?:[^']|'')*)'|([^!]+))(?:!(.+))?$/.exec(z);
  if (!m) return null;
  const karta = m[1] != null ? m[1].replace(/''/g, "'") : m[2];
  const komorka = (s) => { const x = /^([A-Z]*)(\d*)$/.exec(s || ''); return x ? { c: x[1] ? numerKol(x[1]) : 0, r: x[2] ? +x[2] : 0 } : null; };
  let r1 = 1, c1 = 1, r2 = Infinity, c2 = Infinity;
  if (m[3]) {
    const [p, k] = m[3].split(':');
    const P = komorka(p), K = k === undefined ? P : komorka(k);
    if (!P || !K) return null;
    r1 = P.r || 1; c1 = P.c || 1; r2 = K.r || Infinity; c2 = K.c || Infinity;
  }
  return { karta, r1, c1, r2, c2 };
}

/**
 * Atrapa Google Sheets + Drive. Arkusze: pliki <id>.json { nazwa, karty: [{ nazwa, komorki: [[...]] }] },
 * komórka = tekst albo { f: 'formuła', v: 'wynik' }. Dysk: katalog z indeksem _indeks.json.
 * autoFoldery: nieznany identyfikator folderu traktowany jak istniejący folder główny (serwer deweloperski).
 */
export function atrapaGoogle({ katalogArkuszy, katalogDysku, autoFoldery = false }) {
  fs.mkdirSync(katalogArkuszy, { recursive: true });
  fs.mkdirSync(katalogDysku, { recursive: true });
  const indeksPlik = path.join(katalogDysku, '_indeks.json');
  let ind = { foldery: {}, pliki: {} };
  try { ind = JSON.parse(fs.readFileSync(indeksPlik, 'utf8')); } catch { /* nowy */ }
  const zapiszIndeks = () => fs.writeFileSync(indeksPlik, JSON.stringify(ind, null, 1));
  const sciezka = (fid) => { const f = ind.foldery[fid]; return f.rodzic ? path.join(sciezka(f.rodzic), f.nazwa) : path.join(katalogDysku, f.nazwa); };
  const nowyFolder = (nazwa, rodzic, id) => {
    const nid = id || 'F' + crypto.randomBytes(10).toString('hex');
    ind.foldery[nid] = { nazwa, rodzic: rodzic || null };
    fs.mkdirSync(sciezka(nid), { recursive: true });
    zapiszIndeks();
    return nid;
  };
  const folderIstnieje = (id) => {
    if (ind.foldery[id]) return true;
    if (autoFoldery && /^[\w-]{10,}$/.test(id) && !ind.pliki[id]) { nowyFolder('folder-' + id.slice(0, 12), null, id); return true; }
    return false;
  };
  const arkuszPlik = (id) => path.join(katalogArkuszy, id + '.json');
  const BRAK = (co) => odpowiedz(404, { error: { code: 404, message: 'Requested entity was not found. (' + co + ')' } });

  function wartoscKomorki(c, render) {
    if (c && typeof c === 'object') return render === 'FORMULA' ? (c.f || String(c.v ?? '')) : String(c.v ?? '');
    return c == null ? '' : String(c);
  }
  function odczytaj(ark, zakres, render) {
    const z = parsujZakres(zakres);
    const karta = z && ark.karty.find((k) => k.nazwa === z.karta);
    if (!karta) return null;
    const dane = karta.komorki;
    const wiersze = [];
    for (let r = z.r1; r <= Math.min(z.r2, dane.length); r++) {
      const w = dane[r - 1] || [];
      const rzad = [];
      for (let c = z.c1; c <= Math.min(z.c2, w.length); c++) rzad.push(wartoscKomorki(w[c - 1], render));
      while (rzad.length && rzad[rzad.length - 1] === '') rzad.pop();
      wiersze.push(rzad);
    }
    while (wiersze.length && !wiersze[wiersze.length - 1].length) wiersze.pop();
    return wiersze;
  }

  const funkcja = async function (url, init = {}) {
    const jestSheets = url.startsWith('https://sheets.googleapis.com/');
    const jestDrive = url.startsWith('https://www.googleapis.com/drive/') || url.startsWith('https://www.googleapis.com/upload/drive/');
    if (!jestSheets && !jestDrive) return null;
    if (!/^Bearer dev:/.test(naglowek(init, 'authorization'))) return odpowiedz(401, { error: { code: 401, message: 'Invalid Credentials' } });
    const u = new URL(url);
    const metoda = (init.method || 'GET').toUpperCase();

    if (jestSheets) {
      const m = /^\/v4\/spreadsheets\/([^/]+?)(?:(\/values:batchGet)|\/values\/(.+))?$/.exec(u.pathname);
      if (!m) return odpowiedz(400, { error: { message: 'Atrapa: nieznane zapytanie Sheets' } });
      const id = decodeURIComponent(m[1]);
      if (!fs.existsSync(arkuszPlik(id))) return BRAK('arkusz');
      const ark = JSON.parse(fs.readFileSync(arkuszPlik(id), 'utf8'));
      if (!m[2] && !m[3]) {
        return odpowiedz(200, { properties: { title: ark.nazwa }, sheets: ark.karty.map((k) => ({ properties: { title: k.nazwa, gridProperties: { rowCount: Math.max(1000, k.komorki.length), columnCount: 26 } } })) });
      }
      if (m[2]) {
        const render = u.searchParams.get('valueRenderOption') || 'FORMATTED_VALUE';
        const valueRanges = [];
        for (const z of u.searchParams.getAll('ranges')) {
          const v = odczytaj(ark, z, render);
          if (!v) return odpowiedz(400, { error: { code: 400, message: 'Unable to parse range: ' + z } });
          valueRanges.push({ range: z, majorDimension: 'ROWS', values: v.length ? v : undefined });
        }
        return odpowiedz(200, { spreadsheetId: id, valueRanges });
      }
      if (metoda === 'PUT') {
        const zakres = decodeURIComponent(m[3]);
        const z = parsujZakres(zakres);
        const karta = z && ark.karty.find((k) => k.nazwa === z.karta);
        if (!karta || z.r2 !== z.r1 || z.c2 !== z.c1) return odpowiedz(400, { error: { message: 'Atrapa: zapis tylko do jednej komórki' } });
        if (u.searchParams.get('valueInputOption') !== 'RAW') return odpowiedz(400, { error: { message: 'Atrapa: oczekiwano RAW' } });
        // chronione wiersze (karta.chronioneWiersze) – jak w Google dla konta spoza edytujących zakres
        if ((karta.chronioneWiersze || []).includes(z.r1)) return odpowiedz(400, { error: { message: 'Próbujesz edytować chronioną komórkę lub obiekt. Jeśli musisz dokonać edycji, skontaktuj się z właścicielem arkusza kalkulacyjnego, aby usunąć ochronę.' } });
        const b = JSON.parse(await tekstCiala(init));
        while (karta.komorki.length < z.r1) karta.komorki.push([]);
        const w = karta.komorki[z.r1 - 1];
        while (w.length < z.c1) w.push('');
        w[z.c1 - 1] = String(b.values[0][0]);
        fs.writeFileSync(arkuszPlik(id), JSON.stringify(ark));
        return odpowiedz(200, { spreadsheetId: id, updatedRange: zakres, updatedCells: 1 });
      }
      return odpowiedz(400, { error: { message: 'Atrapa: nieobsługiwane zapytanie Sheets' } });
    }

    // ---- Drive ----
    if (u.pathname === '/upload/drive/v3/files' && metoda === 'POST') {
      const granica = /boundary=([^;]+)/.exec(naglowek(init, 'content-type'))[1];
      const bufor = Buffer.from(await new Response(init.body).arrayBuffer());
      const czesci = [];
      let poz = bufor.indexOf('--' + granica);
      while (poz >= 0) {
        const nast = bufor.indexOf('\r\n--' + granica, poz + 2);
        if (nast < 0) break;
        const czesc = bufor.subarray(poz + granica.length + 4, nast);   // po „--granica\r\n”
        const pusta = czesc.indexOf('\r\n\r\n');
        czesci.push(czesc.subarray(pusta + 4));
        poz = nast + 2;
      }
      const meta = JSON.parse(czesci[0].toString('utf8'));
      const rodzic = meta.parents && meta.parents[0];
      if (!folderIstnieje(rodzic)) return BRAK('folder');
      if (Object.values(ind.pliki).some((p) => p.rodzic === rodzic && p.nazwa === meta.name)) return odpowiedz(500, { error: { message: 'Atrapa: plik o tej nazwie już jest (aplikacja miała sprawdzić)' } });
      const pid = 'P' + crypto.randomBytes(10).toString('hex');
      ind.pliki[pid] = { nazwa: meta.name, rodzic, typ: meta.mimeType };
      fs.writeFileSync(path.join(sciezka(rodzic), meta.name), czesci[1]);
      zapiszIndeks();
      return odpowiedz(200, { id: pid, name: meta.name, webViewLink: 'https://drive.google.com/file/d/' + pid + '/view' });
    }
    if (u.pathname === '/drive/v3/files' && metoda === 'GET') {
      const q = u.searchParams.get('q') || '';
      const rodzic = (/'((?:\\'|[^'])+)' in parents/.exec(q) || [])[1];
      const nazwa = ((/name = '((?:\\.|[^'\\])*)'/.exec(q) || [])[1] || '').replace(/\\(.)/g, '$1');
      const foldery = /mimeType = 'application\/vnd\.google-apps\.folder'/.test(q);
      const pasuje = (f) => f.rodzic === rodzic && (!/name = '/.test(q) || f.nazwa === nazwa);
      if (rodzic && !folderIstnieje(rodzic)) return BRAK('folder');
      const lista = foldery
        ? Object.entries(ind.foldery).filter(([, f]) => pasuje(f)).map(([id, f]) => ({ id, name: f.nazwa }))
        : Object.entries(ind.pliki).filter(([, f]) => pasuje(f)).map(([id, f]) => ({ id, name: f.nazwa }));
      return odpowiedz(200, { files: lista });
    }
    if (u.pathname === '/drive/v3/files' && metoda === 'POST') {
      const b = JSON.parse(await tekstCiala(init));
      if (!folderIstnieje(b.parents && b.parents[0])) return BRAK('folder');
      return odpowiedz(200, { id: nowyFolder(b.name, b.parents[0]) });
    }
    const mp = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mp && metoda === 'GET') {
      const id = decodeURIComponent(mp[1]);
      if (u.searchParams.get('alt') === 'media') {
        const p = ind.pliki[id];
        if (!p) return BRAK('plik');
        return odpowiedz(200, new Uint8Array(fs.readFileSync(path.join(sciezka(p.rodzic), p.nazwa))), p.typ);
      }
      if (ind.pliki[id]) return odpowiedz(200, { id, name: ind.pliki[id].nazwa, mimeType: ind.pliki[id].typ, trashed: false });
      if (folderIstnieje(id)) return odpowiedz(200, { id, name: ind.foldery[id].nazwa, mimeType: 'application/vnd.google-apps.folder', trashed: false });
      return BRAK('plik');
    }
    return odpowiedz(400, { error: { message: 'Atrapa: nieobsługiwane zapytanie Drive ' + metoda + ' ' + u.pathname } });
  };
  funkcja.dodajFolder = (id, nazwa, rodzic) => nowyFolder(nazwa, rodzic || null, id);
  funkcja.plikNaDysku = (id) => { const p = ind.pliki[id]; return p ? path.join(sciezka(p.rodzic), p.nazwa) : null; };
  funkcja.plikiWFolderze = () => Object.values(ind.pliki).map((p) => path.relative(katalogDysku, path.join(sciezka(p.rodzic), p.nazwa)).replace(/\\/g, '/'));
  return funkcja;
}

/** Łączy kilka atrap (pierwsza, która odpowie, wygrywa); `inaczej` dostaje zapytania bez atrapy. */
export function polacz(lista, inaczej) {
  return async (url, init) => {
    for (const f of lista) { const o = f && await f(String(url), init); if (o) return o; }
    if (inaczej) return inaczej(url, init);
    throw new Error('Próba wyjścia do sieci bez atrapy: ' + String(url).split('?')[0]);
  };
}

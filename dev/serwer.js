// Lokalny serwer deweloperski: strona (public/) + serwer aplikacji (ten sam kod co Worker) na atrapach.
// Zapisy do portalu Varmero NIGDY nie wychodzą do prawdziwego portalu (atrapa w pamięci).
// Dane lokalne (baza, „Dysk”, kopie tabel, migawka zleceń) są w dev/dane – folder poza repozytorium.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import worker from '../serwer/src/index.js';
import { utworzD1 } from './d1.js';
import { atrapaVarmero, atrapaTokeninfo, atrapaClaude, atrapaGoogle, polacz } from './atrapy.js';

const KATALOG = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(KATALOG, '..', 'public');
const DANE = path.join(KATALOG, 'dane');
const PORT = +process.env.PORT || 5173;
const EMAIL = process.env.DEV_EMAIL || 'admin@firma.test';
const CLIENT_ID = '460087887322-dcbpakdmkhor2ahf8tlap11ban8ic6gj.apps.googleusercontent.com';
const FOLDER_DEV = 'FOLDERLOKALNYPROTOKOLY01';

fs.mkdirSync(path.join(DANE, 'odczyty'), { recursive: true });
const wczytajJSON = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };

// migawka zleceń z portalu (prywatna) albo fikcyjne dane testowe
let zlecenia = wczytajJSON(path.join(DANE, 'varmero-migawka.json'), null);
if (!zlecenia) zlecenia = (await import('../test/pomocnicze.js')).ZLECENIA;
const zapisyVarmero = [];
const plikKlucza = path.join(DANE, 'klucz-glowny.txt');
if (!fs.existsSync(plikKlucza)) fs.writeFileSync(plikKlucza, crypto.randomBytes(32).toString('base64'));

const google = atrapaGoogle({ katalogArkuszy: path.join(DANE, 'arkusze'), katalogDysku: path.join(DANE, 'dysk'), autoFoldery: true });
const env = {
  DB: utworzD1(path.join(DANE, 'baza.sqlite')),
  KLUCZ_GLOWNY: fs.readFileSync(plikKlucza, 'utf8').trim(),
  WLASCICIEL: EMAIL,
  DOMENY_FIRMOWE: 'firma.test',
  GOOGLE_CLIENT_ID: CLIENT_ID,
  LIMIT_ZAPYTAN: process.env.LIMIT_ZAPYTAN || '900',
  ATRAPA_FETCH: polacz([
    atrapaTokeninfo(CLIENT_ID),
    atrapaVarmero({
      zlecenia, dziennikZapisow: zapisyVarmero,
      urzadzenia: wczytajJSON(path.join(DANE, 'varmero-urzadzenia.json'), {}),
      rejestracje: wczytajJSON(path.join(DANE, 'varmero-rejestracje.json'), {}),
      pliki: wczytajJSON(path.join(DANE, 'varmero-pliki.json'), {})
    }),
    atrapaClaude(path.join(DANE, 'odczyty')),
    google
  ])
};

async function wywolaj(z) {
  const r = await worker.fetch(new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(z), headers: { Origin: 'http://localhost:' + PORT } }), env, { waitUntil() {} });
  return r.json();
}

// pierwsze uruchomienie: ustawienia na atrapy (przez zwykłe API, jak administrator)
{
  const l = await wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:' + EMAIL } });
  const ust = await wywolaj({ akcja: 'ustawienia.pobierz', sesja: l.wynik.sesja });
  if (!ust.wynik.VARMERO_EMAIL) {
    const w = await wywolaj({ akcja: 'ustawienia.zapisz', sesja: l.wynik.sesja, google: 'dev:' + EMAIL, dane: { VARMERO_EMAIL: 'atrapa', VARMERO_PASSWORD: 'atrapa', ANTHROPIC_API_KEY: 'atrapa', FOLDER_ID: FOLDER_DEV } });
    if (!w.ok) console.error('Ustawienia startowe: ' + w.blad);
  }
}

const TYPY = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/dev') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ dev: true, email: EMAIL, zapisyVarmero: zapisyVarmero.length }));
  }
  if (url.pathname === '/api/dev/zapisy-varmero') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(zapisyVarmero, null, 1));
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    const kawalki = [];
    req.on('data', (k) => kawalki.push(k));
    req.on('end', async () => {
      const t0 = Date.now();
      let wynik;
      try {
        const z = JSON.parse(Buffer.concat(kawalki).toString('utf8'));
        wynik = await wywolaj(z);
        console.log(`${new Date().toLocaleTimeString('pl-PL')} ${z.akcja} -> ${wynik.ok ? 'ok' : 'BŁĄD: ' + wynik.blad} (${Date.now() - t0} ms)`);
      } catch (e) {
        wynik = { ok: false, blad: 'Serwer deweloperski: ' + e.message, kod: 'wewnetrzny' };
        console.error(e);
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(wynik));
    });
    return;
  }
  const plik = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  if (!plik.startsWith(PUBLIC) || !fs.existsSync(plik) || fs.statSync(plik).isDirectory()) { res.writeHead(404); return res.end('Nie ma'); }
  res.writeHead(200, { 'content-type': TYPY[path.extname(plik)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(plik).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Protokoły Varmero (lokalnie): http://localhost:${PORT}  (logowanie lokalne: ${EMAIL})`);
  console.log(`Zleceń w atrapie Varmero: ${zlecenia.length}. Zapisy do Varmero, Dysku i tabel są tylko lokalne.`);
});

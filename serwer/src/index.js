/**
 * Punkt wejścia Cloudflare Workera.
 *  - strona:    na GitHub Pages (env.STRONA) – inne ścieżki niż /api przekierowują na nią,
 *  - fetch:     API aplikacji (POST z JSON-em) pod /api; własny adres strony dozwolony zawsze,
 *  - scheduled: synchronizacja statusów z Varmero (Cron Trigger, co godzinę).
 */
import { KONFIG } from './konfig.js';
import { nowyKontekst, wKontekscie } from './kontekst.js';
import { obsluzZapytanie } from './api.js';
import { synchronizacjaCzasowa } from './synchronizacja.js';

const DOMYSLNE_ZRODLA = 'https://mcyniak.github.io,http://localhost:5173,http://127.0.0.1:5173';
const DOMYSLNA_STRONA = 'https://mcyniak.github.io/varmero/';
const MAKS_ZAPYTANIE = 40 * 1024 * 1024;   // PDF do 20 MB jako base64 + dane

function naglowkiCors(zrodlo, env, wlasne) {
  const dozwolone = String(env.DOZWOLONE_ZRODLA || DOMYSLNE_ZRODLA).split(',').map((s) => s.trim()).filter(Boolean);
  dozwolone.push(wlasne);
  const h = { Vary: 'Origin' };
  if (zrodlo && dozwolone.includes(zrodlo)) {
    h['Access-Control-Allow-Origin'] = zrodlo;
    h['Access-Control-Allow-Methods'] = 'POST, GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return { h, dozwolone: !zrodlo || dozwolone.includes(zrodlo) };
}

function json(obiekt, naglowki, status = 200) {
  return new Response(JSON.stringify(obiekt), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...naglowki }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return Response.redirect(env.STRONA || DOMYSLNA_STRONA, 302);
    const zrodlo = request.headers.get('Origin') || '';
    const cors = naglowkiCors(zrodlo, env, url.origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors.h });
    if (!cors.dozwolone) return json({ ok: false, blad: 'Niedozwolone źródło zapytania.', kod: 'brak_dostepu' }, cors.h, 403);
    if (request.method === 'GET') return json({ ok: true, aplikacja: 'Protokoły Varmero', wersja: KONFIG.WERSJA }, cors.h);
    if (request.method !== 'POST') return json({ ok: false, blad: 'Nieobsługiwana metoda.', kod: 'zle_dane' }, cors.h, 405);
    if (+(request.headers.get('Content-Length') || 0) > MAKS_ZAPYTANIE) return json({ ok: false, blad: 'Plik jest za duży.', kod: 'zle_dane' }, cors.h, 413);

    let z = null;
    try { z = JSON.parse(await request.text()); } catch (e) { z = null; }
    if (!z || typeof z.akcja !== 'string') return json({ ok: false, blad: 'Nieprawidłowe zapytanie.', kod: 'zle_dane' }, cors.h);
    const k = nowyKontekst(env, { google: typeof z.google === 'string' ? z.google : '' });
    const wynik = await wKontekscie(k, () => obsluzZapytanie(z));
    return json(wynik, cors.h);
  },

  async scheduled(zdarzenie, env, ctx) {
    ctx.waitUntil(wKontekscie(nowyKontekst(env), () => synchronizacjaCzasowa()).catch((e) => console.error('Synchronizacja: ' + (e && e.message))));
  }
};

/**
 * Kontekst jednego wywołania (zapytanie z przeglądarki albo przebieg synchronizacji):
 * środowisko Workera, baza, token Google pracownika, pamięć tabel i licznik zapytań zewnętrznych.
 * Dzięki AsyncLocalStorage funkcje nie muszą przekazywać go sobie w parametrach.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { BladAplikacji } from './narzedzia.js';

const als = new AsyncLocalStorage();

export function nowyKontekst(env, opcje = {}) {
  return {
    env,
    db: env.DB,
    google: opcje.google || '',      // token dostępu Google zalogowanego pracownika (nie jest zapisywany)
    tabele: {},                      // rekordy wczytane w tym wywołaniu
    ustawienia: null,
    blokady: {},
    zapytan: 0,
    // Cloudflare Workers: plan darmowy = 50 zapytań zewnętrznych na wywołanie, płatny = tysiące.
    limitZapytan: parseInt(env.LIMIT_ZAPYTAN, 10) || 45,
    // Atrapy usług zewnętrznych podstawiają tylko testy i serwer deweloperski (w Workerze nie ma funkcji w env).
    fetch: typeof env.ATRAPA_FETCH === 'function' ? env.ATRAPA_FETCH : (u, i) => fetch(u, i)
  };
}

export function wKontekscie(k, fn) {
  return als.run(k, fn);
}

export function kontekst() {
  const k = als.getStore();
  if (!k) throw new Error('Brak kontekstu wywołania.');
  return k;
}

export function pozostaloZapytan() {
  const k = kontekst();
  return k.limitZapytan - k.zapytan;
}

/** Zapytanie do usługi zewnętrznej (Varmero, Google, Claude) z kontrolą limitu na wywołanie. */
export async function pobierz(url, init) {
  const k = kontekst();
  if (k.zapytan >= k.limitZapytan) {
    throw new BladAplikacji('Serwer wykorzystał limit zapytań do usług zewnętrznych w jednym wywołaniu. Spróbuj ponownie – to, co już zapisano, zostaje.', 'limit');
  }
  k.zapytan++;
  return k.fetch(url, init);
}

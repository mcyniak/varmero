// Wspólny stan aplikacji (dane słownikowe + pamięć rejestru).
import { api } from './api.js';

export const S = {
  uzytkownik: null, konfiguracja: null, statusy: {}, etapy: [], pytania: [],
  inwestycje: [], instalatorzy: [], notatka: 'brak uwag', notatkaWewn: 'brak uwag', oem: {}, nadawca: '',
  rejestr: null, synchronizacja: null
};

export async function wczytajStart() {
  const w = await api('start');
  Object.assign(S, w);
  return w;
}

export async function wczytajRejestr(wymus) {
  if (S.rejestr && !wymus) return S.rejestr;
  const w = await api('rejestr');
  S.rejestr = w.wpisy;
  S.synchronizacja = w.synchronizacja;
  return S.rejestr;
}

export function zaktualizujWpis(wpis) {
  if (!S.rejestr || !wpis) return;
  const i = S.rejestr.findIndex((x) => x.id === wpis.id);
  if (i >= 0) S.rejestr[i] = wpis; else S.rejestr.push(wpis);
}

export const nazwaEtapu = (k) => (S.etapy.find((e) => e.klucz === k) || {}).nazwa || k;
export const nazwaStatusu = (k) => S.statusy[k] || k || '–';
export const inwestycja = (id) => S.inwestycje.find((i) => i.id === id) || null;
export const instalator = (id) => S.instalatorzy.find((i) => i.id === id) || null;
export const czyAdmin = () => S.uzytkownik && S.uzytkownik.rola === 'admin';

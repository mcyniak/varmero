/**
 * Synchronizacja rejestru z portalem Varmero (Cron Trigger co godzinę + przycisk „Odśwież statusy”).
 *  - każde zlecenie „Pierwsze uruchomienie” z portalu ma swój wpis w rejestrze (id = id zlecenia),
 *  - aktualizowane są status, komentarz i kod OEM, data zamknięcia, liczba plików,
 *  - zlecenie zakończone, którego aplikacja nie wysłała, dostaje źródło „poza aplikacją”
 *    (np. podwykonawca dodał protokół sam) – trafia do zestawień, instalatora wskazuje pracownik,
 *  - dane urządzeń (model, klient z rejestracji, kontakt z Internetem) są dociągane rotacyjnie:
 *    najpierw brakujące, potem najdawniej sprawdzane – w granicach limitu zapytań na przebieg.
 */
import { KONFIG } from './konfig.js';
import { pozostaloZapytan } from './kontekst.js';
import { dataPL, gminaPasuje, listaZTekstu, terazISO } from './narzedzia.js';
import { wczytajTabele, zapiszRekordyHurtem, zBlokada, zapiszUstawienie, zapiszHistorie, sprzatnij } from './baza.js';
import {
  wszystkieZleceniaVarmero, skrotZlecenia, tokenVarmero, urlVarmero, pobierzJsonVarmero, poKilka,
  ostatniKontaktUrzadzenia, ocenInternet, rejestracjaZOdpowiedzi
} from './varmero.js';
import { normalizujModel } from './protokol.js';

const POLA_SYNCHRONIZOWANE = ['nrZlecenia', 'deviceId', 'gmina', 'ulica', 'nrDomu', 'kodPocztowy', 'snWewn', 'snZewn',
  'statusVarmero', 'statusZmiana', 'komentarzOem', 'kodOem', 'dataZamkniecia', 'plikiVarmero'];
const STATUSY_PO_PROTOKOLE = ['ts_completed', 'ts_closed', 'ts_tobesettled', 'ts_objections'];

/** Ostatni komentarz osoby spoza FlexiPower (OEM), np. „brak podłączenia do Internetu”. */
export function ostatniKomentarzOem(komentarze) {
  const oem = (komentarze || []).filter((c) => c && c.content && !/@flexipowergroup\.pl$/i.test(String(c.createdBy || '')));
  if (!oem.length) return '';
  const c = oem[oem.length - 1];
  return String(c.content).trim() + (c.createdAt ? ' (' + dataPL(String(c.createdAt).slice(0, 10)) + ')' : '');
}

export function inwestycjaDlaGminy(gmina, inwestycje) {
  const pasujace = inwestycje.filter((i) => i.aktywna !== 'nie' && gminaPasuje(gmina, listaZTekstu(i.gminy)));
  return pasujace.length === 1 ? pasujace[0].id : '';
}

/** Pola wpisu rejestru wynikające ze zlecenia Varmero. */
export function polaZeZlecenia(s) {
  return {
    taskId: s.taskId, nrZlecenia: s.nrZlecenia, deviceId: s.deviceId,
    gmina: s.gmina, ulica: s.ulica, nrDomu: s.nrDomu, kodPocztowy: s.kodPocztowy,
    snWewn: s.snWewn, snZewn: s.snZewn,
    statusVarmero: s.status, statusZmiana: s.zmieniono || '',
    komentarzOem: ostatniKomentarzOem(s.komentarze), kodOem: s.kodOem || '',
    dataZamkniecia: s.dataZamkniecia ? String(s.dataZamkniecia).slice(0, 10) : '',
    plikiVarmero: String(s.pliki.length)
  };
}

export async function synchronizujStatusy(kto) {
  const start = Date.now();
  const zlecenia = (await wszystkieZleceniaVarmero()).filter((z) => z.taskTypeKey === 'tt_start');
  const wynik = await zBlokada(async () => {
    const rejestr = await wczytajTabele('uruchomienia');
    const inwestycje = await wczytajTabele('inwestycje');
    const poZleceniu = new Map(rejestr.filter((r) => r.taskId).map((r) => [r.taskId, r]));
    const zmiany = [], zmienioneStatusy = [];
    let nowe = 0, pozaAplikacja = 0;

    zlecenia.forEach((z) => {
      const s = skrotZlecenia(z);
      const pola = polaZeZlecenia(s);
      const r = poZleceniu.get(z.id);
      if (!r) {
        pola.id = z.id;
        pola.adres = s.adres;
        pola.inwestycjaId = inwestycjaDlaGminy(s.gmina, inwestycje);
        if (STATUSY_PO_PROTOKOLE.includes(s.status)) { pola.zrodlo = 'poza aplikacją'; pozaAplikacja++; }
        zmiany.push(pola); nowe++;
        return;
      }
      const roznica = {};
      POLA_SYNCHRONIZOWANE.forEach((k) => { if (String(r[k] || '') !== String(pola[k] || '')) roznica[k] = pola[k]; });
      if (!r.inwestycjaId) { const inw = inwestycjaDlaGminy(s.gmina, inwestycje); if (inw) roznica.inwestycjaId = inw; }
      if (!r.adres) roznica.adres = s.adres;
      if (!r.wyslanoDoVarmero && !r.zrodlo && STATUSY_PO_PROTOKOLE.includes(s.status)) {
        roznica.zrodlo = 'poza aplikacją'; pozaAplikacja++;
      }
      if (roznica.statusVarmero) zmienioneStatusy.push({ id: r.id, adres: r.adres || s.adres, z: r.statusVarmero, na: s.status });
      if (Object.keys(roznica).length) { roznica.id = r.id; zmiany.push(roznica); }
    });
    await zapiszRekordyHurtem('uruchomienia', zmiany, kto || 'synchronizacja');
    return { zleceniaVarmero: zlecenia.length, nowe, zmienione: zmiany.length - nowe, zmianyStatusow: zmienioneStatusy, pozaAplikacja };
  });

  // dociąganie danych urządzeń poza blokadą (dużo zapytań), zapis pod blokadą
  try {
    const u = await uzupelnijDaneUrzadzen(kto, KONFIG.URZADZEN_NA_SYNCHRONIZACJE);
    wynik.uzupelnione = u.zmienione;
    wynik.sprawdzoneUrzadzenia = u.sprawdzone;
  } catch (e) {
    wynik.bladUzupelniania = e.message;
  }
  wynik.sekund = Math.round((Date.now() - start) / 1000);
  wynik.czas = terazISO();
  await zapiszUstawienie('OSTATNIA_SYNCHRONIZACJA', JSON.stringify({
    czas: wynik.czas, kto: kto || 'automat', zlecen: wynik.zleceniaVarmero, zmian: wynik.zmianyStatusow.length
  }));
  if (wynik.zmianyStatusow.length) await zapiszHistorie(kto || 'automat', 'synchronizacja', '', 'ok', { zmianyStatusow: wynik.zmianyStatusow.slice(0, 50), nowe: wynik.nowe });
  return wynik;
}

/**
 * Model pompy, klient z rejestracji i kontakt z Internetem: najpierw wpisy, którym brakuje modelu
 * lub klienta, potem niezamknięte zlecenia od najdawniej sprawdzanych.
 */
export async function uzupelnijDaneUrzadzen(kto, limit) {
  const rejestr = await wczytajTabele('uruchomienia');
  const brak = (r) => (!r.model || !r.klient ? 1 : 0);
  const kandydaci = rejestr.filter((r) => r.deviceId && (brak(r) || (r.statusVarmero !== 'ts_closed' && r.statusVarmero !== 'ts_tobesettled')))
    .sort((a, b) => (brak(b) - brak(a)) || String(a.urzadzenieSprawdzono || '').localeCompare(String(b.urzadzenieSprawdzono || '')));
  const naUrzadzenia = Math.floor((pozostaloZapytan() - 3) / 2);   // 2 zapytania na urządzenie, zapas na logowanie
  const doPobrania = kandydaci.slice(0, Math.max(0, Math.min(limit || 100, naUrzadzenia)));
  if (!doPobrania.length) return { sprawdzone: 0, zmienione: 0 };
  const token = await tokenVarmero();
  const teraz = terazISO();
  const zmiany = await poKilka(doPobrania, 3, async (r) => {
    const [d, rj] = await Promise.all([
      pobierzJsonVarmero(urlVarmero(KONFIG.VARMERO_URZADZENIA, 'Device/Get', { id: r.deviceId }), token),
      pobierzJsonVarmero(urlVarmero(KONFIG.VARMERO_URZADZENIA, 'DeviceRegistration/GetList', { Page: 1, PageLength: 5, SearchValue: r.deviceId }), token)
    ]);
    const zm = { id: r.id, urzadzenieSprawdzono: teraz };
    if (d) {
      const kontakt = ostatniKontaktUrzadzenia(d);
      if (!r.model && d.name) zm.model = normalizujModel(d.name) || d.name;
      if (kontakt !== String(r.ostatniKontakt || '')) zm.ostatniKontakt = kontakt;
      const net = ocenInternet(kontakt);
      if (net !== r.internet) zm.internet = net;
    }
    const reg = rejestracjaZOdpowiedzi(rj, r.deviceId);
    if (reg && !r.klient && reg.klient) zm.klient = reg.klient;
    return zm;
  });
  await zBlokada(() => zapiszRekordyHurtem('uruchomienia', zmiany, kto || 'synchronizacja'));
  return { sprawdzone: zmiany.length, zmienione: zmiany.filter((z) => Object.keys(z).length > 2).length };
}

/** Przebieg z Cron Triggera. */
export async function synchronizacjaCzasowa() {
  try {
    await sprzatnij();
    return await synchronizujStatusy('automat');
  } catch (e) {
    await zapiszHistorie('automat', 'synchronizacja', '', 'błąd', e.message);
    throw e;
  }
}

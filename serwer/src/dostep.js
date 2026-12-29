/**
 * Kontrola dostępu.
 * 1. Przeglądarka loguje pracownika w Google (token dostępu: e-mail + Dysk/arkusze).
 * 2. Serwer sprawdza token u Google (tokeninfo): wydany dla naszego klienta OAuth, e-mail potwierdzony.
 * 3. Konto z domeny firmowej (DOMENY_FIRMOWE) wchodzi od razu: przy pierwszym logowaniu trafia na listę
 *    użytkowników jako pracownik. Inne konta – tylko gdy już są na liście. Właściciel (sekret WLASCICIEL) – zawsze.
 * 4. Serwer wydaje własną sesję podpisaną HMAC (12 h) – kolejne zapytania niosą tylko ją.
 * Rola sprawdzana jest przy KAŻDYM zapytaniu, więc wyłączenie konta na liście działa od razu.
 */
import { KONFIG } from './konfig.js';
import { kontekst, pobierz } from './kontekst.js';
import { BladAplikacji, terazISO } from './narzedzia.js';
import { wczytajTabele, wyczyscPamiecTabel, zapiszRekord, zapiszHistorie, kluczSesji } from './baza.js';

const ZAKRES_DYSKU = 'https://www.googleapis.com/auth/drive';

export function wlasciciel() {
  return String(kontekst().env.WLASCICIEL || '').trim().toLowerCase();
}

export function clientIdGoogle() {
  return String(kontekst().env.GOOGLE_CLIENT_ID || KONFIG.GOOGLE_CLIENT_ID);
}

/** Czy adres jest z domeny firmowej (dokładna zgodność domeny; bez ustawionej domeny – nigdy). */
export function kontoFirmowe(email) {
  const domeny = String(kontekst().env.DOMENY_FIRMOWE || '').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);
  const czesci = String(email || '').toLowerCase().split('@');
  return czesci.length === 2 && !!czesci[0] && domeny.includes(czesci[1]);
}

const znajdzUzytkownika = async (email) => (await wczytajTabele('uzytkownicy')).find((x) => String(x.email).toLowerCase() === email);

const b64url = (bajty) => Buffer.from(bajty).toString('base64url');

/** Rola użytkownika lub null, gdy nie ma dostępu. */
export async function rolaUzytkownika(email) {
  email = String(email || '').toLowerCase();
  if (!email) return null;
  if (email === wlasciciel()) return 'admin';
  const u = await znajdzUzytkownika(email);
  if (!u || u.aktywny === 'nie') return null;
  return u.rola === 'admin' ? 'admin' : 'pracownik';
}

/** Logowanie tokenem dostępu Google -> sesja aplikacji. */
export async function zalogujTokenemGoogle(googleToken) {
  const clientId = clientIdGoogle();
  if (!googleToken || typeof googleToken !== 'string' || googleToken.length > 4000) throw new BladAplikacji('Nieprawidłowe logowanie.', 'brak_dostepu');

  const odp = await pobierz('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(googleToken));
  if (odp.status !== 200) throw new BladAplikacji('Logowanie Google nie powiodło się. Spróbuj ponownie.', 'brak_dostepu');
  const t = await odp.json();
  if (t.aud !== clientId && t.azp !== clientId) throw new BladAplikacji('Logowanie z nieznanej aplikacji.', 'brak_dostepu');
  if (String(t.email_verified) !== 'true' || !t.email) throw new BladAplikacji('Adres e-mail konta Google nie jest potwierdzony.', 'brak_dostepu');
  if (!(+t.expires_in > 0)) throw new BladAplikacji('Logowanie wygasło. Zaloguj się ponownie.', 'brak_dostepu');
  if (String(t.scope || '').split(' ').indexOf(ZAKRES_DYSKU) < 0) {
    throw new BladAplikacji('Aplikacja potrzebuje dostępu do Dysku Google (protokoły PDF i tabele inwestycji). Zaloguj się ponownie i zaznacz dostęp do Dysku.', 'brak_dostepu');
  }

  const email = String(t.email).toLowerCase();
  if (email !== wlasciciel() && kontoFirmowe(email) && !(await znajdzUzytkownika(email))) {
    try {
      await zapiszRekord('uzytkownicy', { email, rola: 'pracownik', aktywny: 'tak', imie: '', dodano: terazISO(), dodal: 'pierwsze logowanie' }, email);
    } catch (e) {
      if (!(e instanceof BladAplikacji) || e.kod !== 'konflikt') throw e;
      wyczyscPamiecTabel();   // to samo konto zalogowało się równocześnie w drugiej karcie
    }
  }
  const rola = await rolaUzytkownika(email);
  const u = await znajdzUzytkownika(email);
  if (!rola) {
    await zapiszHistorie(email, 'logowanie', '', 'odmowa', u ? 'konto wyłączone' : 'konto spoza firmy');
    throw new BladAplikacji(u ? 'Dostęp konta ' + email + ' został wyłączony przez administratora.'
      : 'Konto ' + email + ' nie ma dostępu do aplikacji. Zaloguj się firmowym kontem Google.', 'brak_dostepu');
  }
  const imie = (u && u.imie) || email;
  const wygasa = Math.floor(Date.now() / 1000) + KONFIG.SESJA_GODZIN * 3600;
  const tresc = b64url(new TextEncoder().encode(JSON.stringify({ e: email, x: wygasa, n: imie })));
  const podpis = new Uint8Array(await crypto.subtle.sign('HMAC', await kluczSesji(), new TextEncoder().encode(tresc)));
  await zapiszHistorie(email, 'logowanie', '', 'ok', '');
  return { sesja: tresc + '.' + b64url(podpis), email, imie, rola, wygasa };
}

/** Sprawdza sesję z zapytania. Zwraca { email, imie, rola } albo rzuca błąd. */
export async function sprawdzSesje(sesja) {
  const bladSesji = new BladAplikacji('Sesja wygasła. Zaloguj się ponownie.', 'sesja');
  if (!sesja || typeof sesja !== 'string' || sesja.length > 2000) throw bladSesji;
  const czesci = sesja.split('.');
  if (czesci.length !== 2) throw bladSesji;
  let poprawny = false;
  try {
    poprawny = await crypto.subtle.verify('HMAC', await kluczSesji(), Buffer.from(czesci[1], 'base64url'), new TextEncoder().encode(czesci[0]));
  } catch (e) {
    if (e instanceof BladAplikacji) throw e;
    poprawny = false;
  }
  if (!poprawny) throw bladSesji;
  let dane;
  try { dane = JSON.parse(Buffer.from(czesci[0], 'base64url').toString('utf8')); } catch (e) { throw bladSesji; }
  if (!dane || +dane.x < Math.floor(Date.now() / 1000)) throw bladSesji;
  const rola = await rolaUzytkownika(dane.e);
  if (!rola) throw new BladAplikacji('Twoje konto nie ma już dostępu do aplikacji.', 'brak_dostepu');
  return { email: dane.e, imie: dane.n || dane.e, rola };
}

export function wymagajAdmina(u) {
  if (!u || u.rola !== 'admin') throw new BladAplikacji('Ta czynność wymaga uprawnień administratora.', 'brak_dostepu');
}

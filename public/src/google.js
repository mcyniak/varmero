// Logowanie Google (token dostępu: tożsamość + Dysk i arkusze) – jak w aplikacji audytowej.
// Token trafia do serwera aplikacji tylko przy czynnościach na Dysku i w tabelach (zapis protokołu,
// wpis w tabeli inwestycji). Serwer go nie zapisuje; ważny godzinę, potem odnawia się sam.
import { KONFIG } from '../config.js';

const ZAKRES_DYSKU = 'https://www.googleapis.com/auth/drive';
const ZAKRES = 'openid email ' + ZAKRES_DYSKU;
const KLUCZ = 'varmero.google';

let token = (() => { try { return JSON.parse(sessionStorage.getItem(KLUCZ)); } catch { return null; } })();
let oczekujace = null;

function zapamietaj(t) {
  token = t;
  try { if (t) sessionStorage.setItem(KLUCZ, JSON.stringify(t)); else sessionStorage.removeItem(KLUCZ); } catch { /* bez pamięci sesji też działa */ }
}

export const maToken = () => Boolean(token && token.wygasa > Date.now() + 60_000);
export const tokenTeraz = () => (maToken() ? token.wartosc : '');
export function zapomnijToken() { if (token && !token.dev) zapamietaj({ ...token, wygasa: 0 }); }
export function wylogujGoogle() { zapamietaj(null); }

/** Tryb lokalny (serwer deweloperski): token „dev:email” obsługiwany przez atrapy. */
export function ustawTokenLokalny(email) {
  zapamietaj({ wartosc: 'dev:' + email, wygasa: Date.now() + 12 * 3600_000, dev: true, email });
}

function biblioteka() {
  return new Promise((ok, blad) => {
    const start = Date.now();
    (function czekaj() {
      if (window.google && google.accounts && google.accounts.oauth2) return ok();
      if (Date.now() - start > 10_000) return blad(new Error('Nie udało się wczytać logowania Google. Sprawdź Internet i odśwież stronę.'));
      setTimeout(czekaj, 100);
    })();
  });
}

/**
 * Ważny token Google. Pierwsze logowanie (wybor = true) pokazuje wybór konta – ważne, gdy w przeglądarce
 * jest kilka kont (firmowe i prywatne). Kolejne odnowienia przechodzą bez pytania – okienko tylko mignie.
 */
export async function tokenGoogle({ wybor = false, clientId } = {}) {
  if (!wybor && maToken()) return token.wartosc;
  if (token && token.dev) return token.wartosc;
  await biblioteka();
  if (oczekujace) return oczekujace;
  const podpowiedz = token && token.email;
  oczekujace = new Promise((ok, blad) => {
    const klient = google.accounts.oauth2.initTokenClient({
      client_id: clientId || KONFIG.GOOGLE_CLIENT_ID,
      scope: ZAKRES,
      include_granted_scopes: true,
      login_hint: podpowiedz || undefined,
      callback: (odp) => {
        if (odp.error) return blad(new Error(odp.error_description || odp.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(odp, ZAKRES_DYSKU)) {
          return blad(new Error('Bez dostępu do Dysku Google aplikacja nie zapisze protokołów ani tabel. Zaloguj się ponownie i zaznacz dostęp do Dysku.'));
        }
        zapamietaj({ wartosc: odp.access_token, wygasa: Date.now() + Number(odp.expires_in) * 1000, email: podpowiedz || '' });
        ok(odp.access_token);
      },
      error_callback: (b) => blad(new Error(
        b.type === 'popup_closed' ? 'Logowanie Google przerwane.' :
          b.type === 'popup_failed_to_open' ? 'Przeglądarka zablokowała okno logowania Google – zezwól na wyskakujące okna dla tej strony.' :
            (b.message || b.type)))
    });
    klient.requestAccessToken({ prompt: wybor ? 'select_account' : '' });
  }).finally(() => { oczekujace = null; });
  return oczekujace;
}

/** Po zalogowaniu w aplikacji zapamiętujemy e-mail – odnowienie tokenu podpowie właściwe konto. */
export function zapamietajEmail(email) {
  if (token) zapamietaj({ ...token, email });
}

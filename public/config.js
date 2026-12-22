// Konfiguracja strony. Wartości jawne z założenia (strona jest publiczna) – sekrety są tylko na serwerze.
const lokalnie = ['localhost', '127.0.0.1'].includes(location.hostname);

export const KONFIG = {
  // API jest pod tym samym adresem co strona (Cloudflare Worker; lokalnie: npm start).
  API: '/api',
  // Klient OAuth Google (projekt 460087887322 – ten sam co aplikacja audytowa).
  GOOGLE_CLIENT_ID: '460087887322-dcbpakdmkhor2ahf8tlap11ban8ic6gj.apps.googleusercontent.com',
  WERSJA: '2.0.0',
  LOKALNIE: lokalnie
};

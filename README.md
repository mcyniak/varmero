# Protokoły Varmero – FlexiPower Group

Aplikacja internetowa do obsługi protokołów pierwszego uruchomienia pomp ciepła Varmero:
odbiór i kontrola skanów, dodawanie do portalu serwis.varmero.pl, wpis w tabelach montażowych Google,
rejestr uruchomień, monitorowanie statusów OEM i zestawienia do faktury dla OEM Energy.

Pracownik dostaje jeden link: **https://mcyniak.github.io/varmero/** – loguje się firmowym kontem Google i pracuje.
Nic nie instaluje, nie konfiguruje skryptów, zakładek ani folderów.

> Ta wersja jest napisana od nowa (22.12.2026). Nie korzysta z poprzedniej wersji (skrót w Chrome, instalatory,
> karta „Odbiory Varmero” z wklejaniem paczek).

## Jak to działa

```
 Pracownik (przeglądarka)                     Serwer aplikacji – Cloudflare Worker (działa 24/7, nie na komputerze)
 mcyniak.github.io/varmero  ── HTTPS ──▶      varmero-protokoly.scyzoryk.workers.dev/api
   • logowanie Google (konto + Dysk)            • baza D1: rejestr, inwestycje, instalatorzy, użytkownicy, historia
   • podgląd PDF (pdf.js)                       • hasło Varmero i klucz Claude – zaszyfrowane w bazie
   • Excel (ExcelJS), szkic e-maila (.eml)      • co godzinę: statusy z Varmero (Cron Trigger)
                                                   │              │                │
                                    moje.varmero.pl        Claude API      Google Sheets / Drive
                                    (API portalu)          (odczyt skanu)  (tokenem zalogowanego pracownika)
```

* **Strona** (`public/`) – statyczna, na GitHub Pages (publikacja przy pushu do `main`). Nie zawiera sekretów
  ani danych klientów. Adres `https://mcyniak.github.io` jest już w kliencie OAuth Google (aplikacja audytowa) –
  konsola Google Cloud jest dla kont firmowych zablokowana do czasu włączenia weryfikacji dwuetapowej przez administratora.
* **Serwer** (`serwer/`) – Cloudflare Worker z bazą D1. Woła portal Varmero (przeglądarka nie może – CORS),
  Claude API i Google. Sekrety: `KLUCZ_GLOWNY` (szyfrowanie haseł w bazie, podpis sesji) i `WLASCICIEL`
  (administrator główny) – ustawiane poleceniem `wrangler secret put`, nigdy w repozytorium.
* **Google** – tabele montażowe i protokoły PDF na Dysku są obsługiwane **uprawnieniami zalogowanego pracownika**
  (token Google przekazywany przy zapisie, serwer go nie przechowuje). Nie ma konta serwisowego ani Apps Script
  (Apps Script jest wyłączony w firmowym Google Workspace).
* **Dane** – baza D1 (nie localStorage). Każdy wpis ma wersję – zapis ze starą wersją jest odrzucany (dwie osoby
  nie nadpiszą sobie zmian), zapisy hurtowe idą pod blokadą, każda operacja trafia do historii.

### Portal Varmero – co ustalono (22.12.2026, tylko odczyt)

* Portal **nie ma oficjalnego, dokumentowanego API**. Strona serwis.varmero.pl korzysta z wewnętrznego REST API
  `moje.varmero.pl/api-client` i `/api-device` (logowanie tokenem JWT ważnym 6 h). Aplikacja wysyła **te same zapytania,
  co strona portalu** – z serwera. Producent może je zmienić bez uprzedzenia – wtedy aplikacja pokaże błąd, nie zgaduje.
* „Uruchomiono poprawnie” w portalu = wysłanie pliku (`File/InitUpload` → `UploadChunk` → `UploadFinish`) +
  `Task/Update { taskStatusKey: ts_completed, notes, internalNotes, installationStatusKey: launched_permanently }` +
  `Device/SetDeviceConsent` (portal domyślnie wysyła zgody = fałsz; aplikacja wysyła wartości z ankiety protokołu
  albo nie zmienia zgód).
* Statusy zleceń: Nowe, **Przypisano**, Przyjęte, **W trakcie**, **Zakończone** (protokół dodany – czeka na OEM),
  **Zamknięte** (OEM zweryfikował – np. komentarz „bez uwag”), Do rozliczenia, Zastrzeżenia, Odrzucono.
  Statusu „Zakończono” z procedury **nie ma** – w praktyce oznacza „Zamknięte”.
* „Pompa niepodłączona do sieci” = **brak Internetu** (komentarze OEM: „brak podłączenia do Internetu”; takie
  zlecenia OEM cofa do „W trakcie”). Aplikacja sprawdza w Varmero, kiedy pompa ostatnio wysłała dane.
* Wszystkie protokoły dodaje to samo firmowe konto (także podwykonawca) – instalatora nie da się poznać po koncie,
  dlatego aplikacja czyta podpis instalatora z protokołu i proponuje osobę, a pracownik potwierdza.

## Co jest automatyczne, a co wymaga decyzji człowieka

| Czynność | Automatycznie | Decyzja pracownika |
|---|---|---|
| Odczyt nazwy pliku, skanu (pismo ręczne, krzyżyki, podpisy, data) | tak (Claude Haiku 5.5; „Przeczytaj dokładniej” – Opus 5.5) | sprawdza pola oznaczone „do sprawdzenia” |
| Znalezienie zlecenia w Varmero (numery seryjne, adres) | tak; przy niejednoznaczności **nie wybiera sama** | wybiera zlecenie, gdy jest kilka |
| Kontrola protokołu (strony, pola, listy kontrolne, podpisy, data, Internet, zgodność z Varmero) | tak – lista problemów z numerem strony | ocenia błędy, ew. świadomie wysyła mimo braków |
| Instalator | propozycja z podpisu | wybiera / potwierdza |
| Data otrzymania protokołu | podpowiedź „dziś” | potwierdza |
| PDF na Dysk, wpis w rejestrze, „Nazwisko – dd.mm.rrrr” w tabeli inwestycji | tak (z kontrolą, że nic nie nadpisuje) | wskazuje wiersz, gdy adres niejednoznaczny |
| Dodanie do Varmero + notatki „brak uwag” + „Uruchomiono poprawnie” | tak, z ponownym sprawdzeniem zlecenia i weryfikacją po wysłaniu | **tylko po zaznaczeniu potwierdzenia i kliknięciu** |
| Statusy Varmero, komentarze OEM, protokoły dodane poza aplikacją (podwykonawca) | tak, co godzinę + przycisk „Odśwież statusy” | – |
| Zestawienie Excel (format „PC do FV”) | tak, jednym kliknięciem | wybiera inwestycję, może poprawić komórki |
| Szkic e-maila do OEM z załącznikiem (.eml, klasyczny Outlook) | tak | **wysyła sam** z Outlooka |
| Zgoda OEM na fakturę, numer faktury | – | wpisuje po odpowiedzi OEM (osobno od weryfikacji protokołu) |

Etapy w rejestrze: oczekuje na protokół → protokół otrzymany → wymaga poprawy → w Varmero (czeka na OEM) →
uwagi OEM do wyjaśnienia → zweryfikowany → zestawienie przekazane do OEM → zgoda OEM na fakturę → zafakturowane.

## Status funkcji (rzetelnie)

| Funkcja | Zaimplementowane | Przetestowane lokalnie | Na rzeczywistym systemie | Wymaga konfiguracji |
|---|---|---|---|---|
| Logowanie Google (konto + Dysk), dostęp dla domeny firmowej, sesja 12 h | ✔ | ✔ (logowanie testowe) | ✘ | adres strony w „Authorized JavaScript origins” klienta OAuth |
| Baza D1, wersje wpisów, blokady, historia, szyfrowanie sekretów | ✔ | ✔ (D1 na node:sqlite) | ✘ | `wrangler d1 create` + sekrety |
| Odczyt API Varmero (lista, filtry, urządzenie, rejestracja, pobranie pliku) | ✔ | ✔ (atrapa + migawka zleceń) | ✔ zapytania sprawdzone na żywo (tylko odczyt), kod aplikacji – ✘ | login i hasło Varmero w ustawieniach |
| Zapis do Varmero (plik, notatki, „Uruchomiono poprawnie”, zgody) | ✔ (wg kodu strony portalu) | ✔ (atrapa) | ✘ – **pierwszy prawdziwy zapis tylko za zgodą właściciela** | j.w. |
| Synchronizacja statusów co godzinę | ✔ | ✔ (migawka; także z limitem planu darmowego) | ✘ | Cron Trigger w `wrangler.toml` |
| Odczyt skanów (Claude) | ✔ | ✔ tylko z odczytem wzorcowym | ✘ | klucz Claude API w ustawieniach |
| Kontrola protokołu (reguły) | ✔ | ✔ (testy + prawdziwy skan) | ✘ | – |
| Dopasowanie wiersza w tabeli montażowej | ✔ | ✔ na lokalnych kopiach tabel | ✘ | inwestycja dodana w aplikacji |
| Zapis „Nazwisko – data” w tabeli inwestycji (Sheets API, jedna komórka, RAW) | ✔ | ✔ (atrapa Sheets) | ✘ | **formułę poprzedniej wersji w nagłówku trzeba zamienić na nagłówek** – przycisk w Inwestycjach |
| PDF na Dysku (folder adresu, bez nadpisywania) | ✔ | ✔ (atrapa Drive) | ✘ | folder na protokoły (ustawienia albo inwestycja) |
| Zestawienie Excel | ✔ | ✔ – style komórek zgodne ze wzorem | – | – |
| Szkic e-maila .eml (X-Unsent) | ✔ | ✔ struktura MIME sprawdzona | ✘ otwarcie w Outlooku nie sprawdzone | e-mail OEM w ustawieniach |

## Koszty utrzymania

* GitHub Pages – 0 zł. Google (Arkusze, Dysk) – w ramach Google Workspace firmy.
* Cloudflare Workers + D1: plan darmowy wystarcza na start (limit 10 ms procesora i 50 zapytań zewnętrznych na
  wywołanie – dane urządzeń uzupełniane po kilka na godzinę). **Zalecany Workers Paid – 5 USD / mies.**: brak ryzyka
  przekroczenia limitu procesora przy dużych skanach i rejestrze, dane urządzeń uzupełniane od razu
  (wtedy w `serwer/wrangler.toml` ustaw `LIMIT_ZAPYTAN = "900"`).
* Claude API – Haiku 5.5: ok. 0,01 zł za protokół; „Przeczytaj dokładniej” (Opus 5.5): ok. 0,30–0,50 zł.

## Bezpieczeństwo

* Hasło Varmero i klucz Claude są w bazie serwera, zaszyfrowane (AES-GCM, klucz z sekretu `KLUCZ_GLOWNY`).
  Strona może je ustawić, ale nigdy nie odczyta.
* W kodzie nie ma haseł, kluczy, danych klientów, protokołów ani kopii tabel (dane lokalne w `dev/dane/`
  są poza gitem; dane w testach są fikcyjne) – kod można bezpiecznie trzymać także w publicznym repozytorium.
* Dostęp: każde konto Google z domeny firmowej (`DOMENY_FIRMOWE` w `serwer/wrangler.toml`) – bez dodawania, jako pracownik –
  i administrator główny. Na liście użytkowników administrator zmienia rolę albo wyłącza konto (działa od razu).
  Role: pracownik / administrator. Serwer przyjmuje zapytania tylko ze strony aplikacji (CORS + sprawdzenie źródła).
* Arkusze i Dysk – uprawnieniami pracownika, który wykonuje czynność; token Google nie jest zapisywany.
* Hasła serwisowe urządzeń zwracane przez portal są odrzucane przy odczycie i nigdzie nie trafiają.
* Ochrona przed błędami: ten sam plik nie zostanie zarejestrowany drugi raz (skrót SHA-256); zlecenie „Zakończone”/„Zamknięte”
  nie jest obsługiwane jako nowe; zlecenie naprawy nie jest brane jako uruchomienie; przy kilku pasujących adresach aplikacja
  nie wybiera sama; przed wysłaniem do Varmero stan zlecenia jest sprawdzany ponownie; podwójne kliknięcie nie wyśle dwa razy;
  w tabelach Google zmieniana jest jedna komórka, a cudzy wpis lub formuła blokują zapis.
* Skany są wysyłane do Anthropic (Claude API) – zgoda z 22.12.2026.

## Wdrożenie (administrator, jednorazowo)

1. `npx wrangler login` (logowanie do Cloudflare w przeglądarce).
2. `npx wrangler d1 create varmero-protokoly` – identyfikator bazy wpisz w `serwer/wrangler.toml` (`database_id`).
3. Sekrety serwera (z folderu `serwer/`):
   `npx wrangler secret put KLUCZ_GLOWNY` (losowy ciąg, min. 32 znaki – np. `openssl rand -base64 32`),
   `npx wrangler secret put WLASCICIEL` (e-mail administratora głównego).
4. `npm run wdroz` – wysyła serwer (`https://varmero-protokoly.scyzoryk.workers.dev/api`, adres w `public/config.js`).
5. Push do `main` → GitHub Pages publikuje stronę (Pages: źródło „GitHub Actions”). Adres `https://mcyniak.github.io`
   jest w „Authorized JavaScript origins” klienta OAuth (ten sam klient co aplikacja audytowa).
6. Otwórz stronę, zaloguj się. Ustawienia administratora: login i hasło Varmero („Zapisz i sprawdź połączenie”),
   klucz Claude API, folder na protokoły (link do folderu na Dysku), e-mail OEM, użytkownicy.
7. Inwestycje (link do tabeli montażowej → kolumny rozpoznawane po nagłówkach) i instalatorzy. Gdzie w nagłówku kolumny
   protokołu jest formuła poprzedniej wersji – „Przygotuj kolumnę protokołu” (za potwierdzeniem).

Zmiana serwera: `npm run wdroz` (sprawdzenie bez wysyłania: `npm run sprawdz`). Zmiana strony: push do `main`.

## Praca lokalna i testy

```
npm test          # testy (atrapy Varmero, Claude, Google Sheets/Drive; D1 na node:sqlite; dane fikcyjne)
npm start         # http://localhost:5173 – ten sam kod serwera w Node, wszystkie zapisy tylko lokalne
```

`dev/dane/` (poza gitem) może zawierać prywatną migawkę zleceń, kopie tabel i odczyty wzorcowe do testów.

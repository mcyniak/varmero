/**
 * Odczyt zeskanowanego protokołu przez Claude API (pismo ręczne, krzyżyki, podpisy).
 * Zgoda użytkownika na wysyłanie skanów do Anthropic: 22.12.2026. Domyślnie Claude Haiku 5.5
 * (tanio, szybko), przycisk „Przeczytaj dokładniej” = Claude Opus 5.5.
 *
 * Model NIE ocenia poprawności protokołu – tylko opisuje, co widzi (z pewnością odczytu).
 * Ocenę robią reguły w protokol.js. Zapytanie idzie zwykłym HTTP (Workers bez SDK Anthropic –
 * jedno zapytanie, structured outputs).
 */
import { KONFIG } from './konfig.js';
import { pobierz } from './kontekst.js';
import { BladAplikacji, bezpiecznyJSON } from './narzedzia.js';
import { ustawienie } from './baza.js';

/** Pytania z list kontrolnych wzoru PU/VPM (06/2025 i 12/2025). warunkowe = puste pole jest dopuszczalne. */
export const PYTANIA_KONTROLNE = [
  { id: 'm1', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Jednostka zewnętrzna zamontowana zgodnie z instrukcją montażową' },
  { id: 'm2', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Zachowano odstęp przed wylotem powietrza (3 m / 1,5 m)' },
  { id: 'm3', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Zachowano odstępy montażowe zgodnie z instrukcją' },
  { id: 'm4', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Jednostka zewnętrzna wypoziomowana na konsoli' },
  { id: 'm5', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Zachowano wymagany obszar strefy bezpieczeństwa' },
  { id: 'm6', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Strefa bezpieczeństwa wolna od otworów okiennych, drzwiowych, wentylacyjnych' },
  { id: 'm7', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Strefa bezpieczeństwa wolna od przyłączy sieci energetycznych' },
  { id: 'm8', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Strefa bezpieczeństwa wolna od zagłębień w gruncie, wlotów kanalizacyjnych' },
  { id: 'm9', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Strefa bezpieczeństwa wolna od źródeł zapłonu' },
  { id: 'm10', sekcja: 'Montaż urządzenia na zewnątrz obiektu', tekst: 'Jednostka zabezpieczona przed deszczem i śniegiem' },
  { id: 'f1', sekcja: 'Fundament, odprowadzenie skroplin', tekst: 'Fundamenty zgodnie z wytycznymi instrukcji' },
  { id: 'f2', sekcja: 'Fundament, odprowadzenie skroplin', tekst: 'Podsypka filtracyjna wokół fundamentów' },
  { id: 'f3', sekcja: 'Fundament, odprowadzenie skroplin', tekst: 'Odpływ skroplin zabezpieczony przed zamarzaniem' },
  { id: 'f4', sekcja: 'Fundament, odprowadzenie skroplin', tekst: 'Syfony odcinające (przy odprowadzeniu skroplin do kanalizacji)', warunkowe: true },
  { id: 'f5', sekcja: 'Fundament, odprowadzenie skroplin', tekst: 'Przewód grzejny rury odpływowej skroplin i jego podłączenie' },
  { id: 'h1', sekcja: 'Osprzęt instalacji hydraulicznej', tekst: 'Zawory odcinające i spustowe na zasilaniu i powrocie (przy zaworach antyzamrożeniowych)', warunkowe: true },
  { id: 'h2', sekcja: 'Osprzęt instalacji hydraulicznej', tekst: 'Zawory odcinające na instalacji ciepłej i zimnej wody użytkowej', warunkowe: true },
  { id: 'h3', sekcja: 'Osprzęt instalacji hydraulicznej', tekst: 'Pompa cyrkulacyjna CWU', warunkowe: true },
  { id: 'h4', sekcja: 'Osprzęt instalacji hydraulicznej', tekst: 'Wszystkie połączenia hydrauliczne szczelne' },
  { id: 'e1', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Sprawdzono podłączenie elektryczne jednostki zewnętrznej' },
  { id: 'e2', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Sprawdzono podłączenie elektryczne jednostki wewnętrznej' },
  { id: 'e3', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Sprawdzono podłączenie komunikacyjne między jednostkami' },
  { id: 'e4', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Wyłącznik różnicowo-prądowy' },
  { id: 'e5', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Zabezpieczenie typ C jednostki zewnętrznej' },
  { id: 'e6', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Zabezpieczenie typ B/C jednostki wewnętrznej' },
  { id: 'e7', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Przewód FTP CAT 6 do podłączenia komunikacyjnego' },
  { id: 'e8', sekcja: 'Podłączenia elektryczne i komunikacyjne', tekst: 'Podłączenia wykonane zgodnie z wytycznymi i schematami' }
];

export const RODZAJE_STRON = {
  dane: 'Strona z danymi klienta i urządzeń',
  konfiguracja: 'Aktualna konfiguracja instalacji',
  lista_montaz: 'Lista kontrolna – montaż, fundament, hydraulika',
  lista_elektryka: 'Lista kontrolna – elektryka, uwagi, przekazanie, podpisy',
  zgody: 'Ankieta zgód dla producenta',
  inna: 'Inny dokument',
  pusta: 'Pusta strona'
};

export function schematOdczytu() {
  var pole = {
    type: 'object', additionalProperties: false, required: ['wartosc', 'pewnosc', 'strona'],
    properties: {
      wartosc: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      pewnosc: { type: 'string', enum: ['pewne', 'niepewne', 'nieczytelne', 'puste'] },
      strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] }
    }
  };
  var kratka = {
    type: 'object', additionalProperties: false, required: ['stan', 'strona'],
    properties: { stan: { type: 'string', enum: ['zaznaczone', 'puste', 'niejasne'] }, strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }
  };
  var takNie = {
    type: 'object', additionalProperties: false, required: ['odpowiedz', 'strona'],
    properties: { odpowiedz: { type: 'string', enum: ['tak', 'nie', 'brak', 'obie', 'niejasne'] }, strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }
  };
  var podpis = {
    type: 'object', additionalProperties: false, required: ['stan', 'strona'],
    properties: { stan: { type: 'string', enum: ['jest', 'brak', 'niejasne'] }, strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }
  };
  function obiekt(pola) {
    var o = { type: 'object', additionalProperties: false, required: Object.keys(pola), properties: pola };
    return o;
  }
  return obiekt({
    strony: {
      type: 'array', items: obiekt({
        numer: { type: 'integer' },
        rodzaj: { type: 'string', enum: Object.keys(RODZAJE_STRON) },
        kod_wzoru: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        czytelnosc: { type: 'string', enum: ['dobra', 'slaba', 'nieczytelna'] }
      })
    },
    klient: pole, telefon: pole, email: pole, kod_pocztowy: pole, miejscowosc: pole, ulica_nr: pole,
    jednostka_zewnetrzna: obiekt({ VPM9008: kratka, VPM9012: kratka, VPM9020: kratka }),
    numery_seryjne_zewnetrzne: { type: 'array', items: pole },
    jednostka_wewnetrzna: obiekt({ eBOX: kratka, kBOX: kratka, hBOX: kratka }),
    numer_seryjny_wewnetrzny: pole,
    czynnik: obiekt({ woda: kratka, glikol: kratka }),
    punkt_zamarzania: pole,
    tryby: obiekt({ co: kratka, cwu: kratka, chlodzenie: kratka }),
    konfiguracja_liczba_zaznaczen: { type: 'integer' },
    lista_kontrolna: {
      type: 'array', items: obiekt({
        id: { type: 'string', enum: PYTANIA_KONTROLNE.map(function (p) { return p.id; }) },
        odpowiedz: { type: 'string', enum: ['tak', 'nie', 'brak', 'obie', 'niejasne'] },
        strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] }
      })
    },
    pomiary_napiec: obiekt({ wpisane: { type: 'boolean' }, wartosci: { anyOf: [{ type: 'string' }, { type: 'null' }] }, strona: { anyOf: [{ type: 'integer' }, { type: 'null' }] } }),
    uwagi: pole,
    uwagi_brak_internetu: { type: 'boolean' },
    data_przekazania: pole,
    przekazanie_tak_nie: takNie,
    podpis_uzytkownika: podpis,
    podpis_serwisu: podpis,
    podpis_serwisu_tekst: pole,
    zgody: obiekt({ zdalny_dostep: takNie, monitorowanie: takNie, email: takNie, sms: takNie, push: takNie, marketing: takNie }),
    ankieta_data_miejsce: pole,
    podpis_ankiety: podpis,
    inne_uwagi_czytajacego: { anyOf: [{ type: 'string' }, { type: 'null' }] }
  });
}

export function instrukcjaOdczytu() {
  var pytania = PYTANIA_KONTROLNE.map(function (p) { return p.id + ': [' + p.sekcja + '] ' + p.tekst; }).join('\n');
  return [
    'Jesteś starannym pracownikiem biura, który przepisuje zeskanowany, ręcznie wypełniony „Protokół uruchomienia” pompy ciepła Varmero (formularz PU/VPM). Przepisujesz WYŁĄCZNIE to, co widać na skanie. Nie oceniasz protokołu i niczego nie uzupełniasz z domysłu.',
    '',
    'Budowa formularza (strony mogą być w dowolnej kolejności, może być 4 lub 5 stron, mogą się trafić strony obce):',
    '- dane: numer i data zgłoszenia, imię i nazwisko użytkownika, telefon, e-mail, kod pocztowy (kratki), miejscowość, ulica / nr posesji, typ jednostki zewnętrznej (kratki VPM 9008 / VPM 9012 / VPM 9020) i do 4 numerów seryjnych jednostki zewnętrznej, typ jednostki wewnętrznej (eBOX / kBOX / hBOX) i jej numer seryjny, czynnik grzewczy (woda + zawory antyzamrożeniowe / glikol z punktem zamarzania), tryby pracy (CO, CWU, chłodzenie).',
    '- konfiguracja: „Aktualna konfiguracja instalacji” – wiele kratek i pól (zasobnik, grzałki, bufor, źródła ciepła, armatura). Policz tylko zaznaczone kratki.',
    '- lista_montaz: „Lista kontrolna uruchomienia” – montaż na zewnątrz, fundament i skropliny, osprzęt hydrauliczny (kolumny Tak / Nie).',
    '- lista_elektryka: podłączenia elektryczne i komunikacyjne (Tak / Nie), w nowszym wzorze pomiary napięć L1–L2 itd., pole „Dodatkowe uwagi”, „Przekazanie urządzenia do eksploatacji” („Z dniem …… pompa … została przekazana” + Tak / Nie) oraz dwa podpisy: użytkownika instalacji (lub zlecającego uruchomienie) i autoryzowanej firmy serwisowej.',
    '- zgody: „Ankieta dotycząca wyrażenia zgód dla producenta” – zdalny dostęp przez Internet, zdalne monitorowanie, e-mail, SMS, PUSH, marketing (Tak / Nie), data i miejsce wypełnienia ankiety, podpis użytkownika.',
    'Kod wzoru jest w stopce, np. „PU/VPM/12/2025/V1”.',
    '',
    'Pytania list kontrolnych – dla każdego podaj odpowiedź po identyfikatorze:',
    pytania,
    '',
    'Zasady:',
    '- „pewnosc”: „pewne” gdy tekst jest wyraźny; „niepewne” gdy odczytujesz, ale możesz się mylić (wtedy wpisz najlepszy odczyt); „nieczytelne” gdy coś jest wpisane, ale nie da się odczytać (wartosc = null); „puste” gdy pole jest niewypełnione (wartosc = null). Nigdy nie wymyślaj wartości.',
    '- „strona” to numer strony w przesłanym pliku PDF (1 = pierwsza strona pliku), a nie numer wydrukowany w stopce.',
    '- Kratka: „zaznaczone” gdy jest krzyżyk/ptaszek/zamalowanie, „puste” gdy czysta, „niejasne” gdy nie da się rozstrzygnąć. Tak/Nie: „brak” gdy żadna kratka nie jest zaznaczona, „obie” gdy zaznaczone obie.',
    '- Numery seryjne przepisuj znak po znaku, bez spacji (np. 7E900550, 2164641558). Litery O i cyfra 0 – rozstrzygaj według kontekstu, przy wątpliwości pewnosc = „niepewne”.',
    '- Daty przepisuj tak, jak są napisane (np. „04.05.26”).',
    '- „uwagi_brak_internetu” = true tylko wtedy, gdy w polu „Dodatkowe uwagi” jest informacja, że pompa nie jest podłączona do Internetu / sieci (brak Internetu, brak Wi‑Fi, brak sieci itp.).',
    '- „podpis_serwisu_tekst”: czytelny podpis firmy serwisowej (imię i nazwisko instalatora), jeśli da się go odczytać.',
    '- Jeśli jakiejś strony nie ma w pliku, pola z tej strony oznacz jako „puste” ze stroną null, a kratki jako „puste”.',
    '- W „inne_uwagi_czytajacego” krótko opisz problemy ze skanem (np. ucięta strona, strona do góry nogami, dokument nie jest protokołem). Jeśli brak problemów: null.'
  ].join('\n');
}

/** Odczytuje protokół (PDF jako base64). Zwraca { odczyt, model, kosztUSD, tokeny }. */
export async function odczytajProtokolClaude(pdfBase64, dokladnie) {
  const klucz = await ustawienie('ANTHROPIC_API_KEY');
  if (!klucz) throw new BladAplikacji('Odczyt skanów jest wyłączony – administrator nie wpisał klucza Claude API.', 'brak_konfiguracji');
  const model = dokladnie ? KONFIG.MODEL_DOKLADNY : KONFIG.MODEL_SZYBKI;
  const cialo = {
    model,
    max_tokens: 16000,
    output_config: { effort: dokladnie ? 'high' : 'low', format: { type: 'json_schema', schema: schematOdczytu() } },
    system: instrukcjaOdczytu(),
    messages: [{
      role: 'user',
      content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 } },
        { type: 'text', text: 'Przepisz ten protokół uruchomienia zgodnie z zasadami.' }
      ]
    }]
  };
  const odp = await pobierz(KONFIG.ANTHROPIC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': klucz, 'anthropic-version': KONFIG.ANTHROPIC_WERSJA },
    body: JSON.stringify(cialo)
  });
  const kod = odp.status;
  const tekstOdp = await odp.text();
  const j = bezpiecznyJSON(tekstOdp, {}) || {};
  if (kod !== 200) {
    const typ = j && j.error && j.error.type;
    console.error('Claude API ' + kod + ': ' + tekstOdp.slice(0, 500));
    if (kod === 401) throw new BladAplikacji('Klucz Claude API jest nieprawidłowy. Administrator musi go poprawić.', 'claude');
    if (kod === 429 || kod === 529 || typ === 'overloaded_error') throw new BladAplikacji('Usługa odczytu jest chwilowo przeciążona. Spróbuj ponownie za minutę.', 'claude');
    throw new BladAplikacji('Odczyt skanu nie powiódł się (kod ' + kod + ').', 'claude');
  }
  if (j.stop_reason === 'refusal') throw new BladAplikacji('Usługa odczytu odmówiła przetworzenia tego pliku. Sprawdź protokół ręcznie.', 'claude');
  if (j.stop_reason === 'max_tokens') throw new BladAplikacji('Odczyt skanu został ucięty. Spróbuj „Przeczytaj dokładniej”.', 'claude');
  const tekst = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const odczyt = bezpiecznyJSON(tekst, null);
  if (!odczyt) throw new BladAplikacji('Odczyt skanu zwrócił nieczytelny wynik. Spróbuj ponownie.', 'claude');
  const u = j.usage || {};
  const ceny = dokladnie ? [4, 20] : [0.1, 0.5];   // USD za 1 mln tokenów (wej./wyj.)
  const koszt = ((u.input_tokens || 0) * ceny[0] + (u.output_tokens || 0) * ceny[1]) / 1e6;
  return { odczyt, model, kosztUSD: Math.round(koszt * 10000) / 10000, tokeny: { wej: u.input_tokens || 0, wyj: u.output_tokens || 0 } };
}

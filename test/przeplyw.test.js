// Pełny przepływ na atrapach: logowanie, synchronizacja, analiza protokołu,
// odbiór (Dysk + rejestr + tabela inwestycji), wysyłka do Varmero, rozliczenie, zestawienie.
import test from 'node:test';
import assert from 'node:assert/strict';
import { przygotuj, zaloguj, pdf, odczytPoprawny, pole, ARKUSZ, FOLDER } from './pomocnicze.js';

function ok(r) { assert.equal(r.ok, true, r.blad); return r.wynik; }

async function konfiguracjaPodstawowa(admin) {
  const inst = [];
  for (const [imie, nazwisko] of [['Paweł', 'Kowalewski'], ['Grzegorz', 'Sołtys']]) inst.push(ok(await admin('instalatorzy.zapisz', { imie, nazwisko })));
  const lop = ok(await admin('instalatorzy.zapisz', { nazwisko: 'Łukasiak', podwykonawca: true, aliasy: 'Lukasiak' }));
  const karty = ok(await admin('inwestycje.karty', { url: 'https://docs.google.com/spreadsheets/d/' + ARKUSZ + '/edit' }));
  assert.deepEqual(karty.karty.map((x) => x.nazwa), ['PV', 'pompy ciepła']);
  const str = ok(await admin('inwestycje.struktura', { url: ARKUSZ, karta: 'pompy ciepła' }));
  assert.equal(str.wierszNaglowka, 1);
  assert.equal(str.pierwszyWiersz, 3, 'wiersz z kluczami (2) ma być pominięty');
  assert.deepEqual(str.propozycja, { kolKlient: 'D', kolAdres: 'E', kolGmina: 'C', kolProtokol: 'H' });
  assert.equal(str.kolumnaProtokoluMaFormule, true);
  assert.equal(str.pierwszaWolnaKolumna, 'I');
  const inw = ok(await admin('inwestycje.zapisz', {
    nazwa: 'Testowo', gminy: 'Testowo', arkuszUrl: ARKUSZ, karta: 'pompy ciepła',
    wierszNaglowka: str.wierszNaglowka, pierwszyWiersz: str.pierwszyWiersz, ...str.propozycja
  }));
  return { inst, lop, inw };
}

test('dostęp: konta firmowe bez dodawania, obce odrzucone; administracja tylko dla admina; sekrety zaszyfrowane', async () => {
  const s = await przygotuj();
  const { wywolaj, admin, env } = s;
  assert.equal((await wywolaj({ akcja: 'rejestr' })).kod, 'sesja');
  assert.equal((await wywolaj({ akcja: 'rejestr', sesja: 'sfałszowana.sesja' })).kod, 'sesja');
  for (const email of ['obcy@gmail.com', 'x@firma.test.obca.pl', 'x@inna-firma.test', 'x@sub.firma.test']) {
    const obcy = await wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:' + email } });
    assert.equal(obcy.ok, false, email);
    assert.match(obcy.blad, /nie ma dostępu/);
  }
  const prac = await zaloguj(s, 'Pracownik@Firma.test');   // nikt go wcześniej nie dodał
  await zaloguj(s, 'pracownik@firma.test');
  const lista = ok(await admin('uzytkownicy.lista')).lista;
  assert.deepEqual(lista.map((x) => [x.email, x.rola, x.aktywny, x.firmowe]), [['pracownik@firma.test', 'pracownik', true, true]]);
  assert.equal((await prac('rejestr')).ok, true);
  assert.equal((await prac('ustawienia.pobierz')).kod, 'brak_dostepu');
  const ust = ok(await admin('ustawienia.pobierz'));
  assert.equal(ust.VARMERO_PASSWORD, '••••••', 'hasło nie może wrócić do przeglądarki');
  assert.equal(ust.ANTHROPIC_API_KEY, '••••••');
  assert.equal(ust.FOLDER_ID, FOLDER);
  // w bazie hasło jest zaszyfrowane
  const wBazie = await env.DB.prepare('SELECT wartosc FROM ustawienia WHERE nazwa = ?').bind('VARMERO_PASSWORD').first('wartosc');
  assert.match(wBazie, /^v1:/);
  assert.equal(wBazie.includes('atrapa'), false);
  ok(await admin('uzytkownicy.zapisz', { email: 'pracownik@firma.test', rola: 'pracownik', aktywny: false }));
  assert.equal((await prac('rejestr')).kod, 'brak_dostepu', 'wyłączenie konta działa od razu');
  const wylaczony = await wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:pracownik@firma.test' } });
  assert.match(wylaczony.blad || '', /wyłączony/, 'ponowne logowanie nie przywraca wyłączonego konta');
  env.DOMENY_FIRMOWE = '';
  assert.equal((await wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:nowy@firma.test' } })).ok, false, 'bez ustawionej domeny nikt nie wchodzi automatycznie');
});

test('logowanie bez zgody na Dysk jest odrzucane; obce źródło zapytania też', async () => {
  const s = await przygotuj({ bezUstawien: true, tokeninfo: { zakresy: 'openid https://www.googleapis.com/auth/userinfo.email' } });
  const r = await s.wywolaj({ akcja: 'logowanie', dane: { googleToken: 'dev:admin@firma.test' } });
  assert.equal(r.ok, false);
  assert.match(r.blad, /dostępu do Dysku/);
  const obce = await s.wywolaj({ akcja: 'stan' }, { Origin: 'https://obca-strona.example' });
  assert.equal(obce.kod, 'brak_dostepu');
  const nasze = await s.wywolaj({ akcja: 'stan' }, { Origin: 'http://test.local' });
  assert.equal(nasze.ok, true);
  const strona = await s.wywolaj({ akcja: 'stan' }, { Origin: 'https://mcyniak.github.io' });
  assert.equal(strona.ok, true);
});

test('synchronizacja tworzy wpisy, rozpoznaje inwestycję i protokoły dodane poza aplikacją', async () => {
  const { admin } = await przygotuj();
  await konfiguracjaPodstawowa(admin);
  const s = ok(await admin('varmero.odswiez'));
  assert.equal(s.zleceniaVarmero, 6, 'naprawa (tt_service) pominięta');
  assert.equal(s.nowe, 6);
  const wpisy = ok(await admin('rejestr')).wpisy;
  const po = Object.fromEntries(wpisy.map((w) => [w.id, w]));
  assert.equal(po.t1.inwestycjaId !== '', true);
  assert.equal(po.t6.inwestycjaId, '', 'inna gmina – bez inwestycji');
  assert.equal(po.t3.zrodlo, 'poza aplikacją');
  assert.equal(po.t3.etap, 'oczekuje_oem');
  assert.equal(po.t4.etap, 'zweryfikowany');
  assert.equal(po.t7.etap, 'do_poprawy', 'OEM cofnął do „W trakcie” z uwagą');
  assert.match(po.t7.komentarzOem, /Internetu/);
  assert.equal(po.t1.model, 'VPM9020');
  assert.equal(po.t1.klient, 'Jan Kowalski');
  assert.equal(po.t1.internet, 'tak');
  assert.equal(po.t2.internet, 'nie');
  assert.equal(JSON.stringify(wpisy).includes('NIE-POWINNO-WYCIEC'), false, 'hasła serwisowe urządzenia nie trafiają do rejestru');
  const s2 = ok(await admin('varmero.odswiez'));
  assert.equal(s2.nowe, 0);
  assert.equal(s2.zmianyStatusow.length, 0);
});

test('plan darmowy (mały limit zapytań): dane urządzeń uzupełniane po kolei w kolejnych przebiegach', async () => {
  const { admin } = await przygotuj({ limitZapytan: '9' });
  const a = ok(await admin('varmero.odswiez'));
  assert.equal(a.nowe, 6);
  assert.equal(a.sprawdzoneUrzadzenia, 2, '9 zapytań: logowanie + 1 strona listy + zapas = 2 urządzenia');
  const b = ok(await admin('varmero.odswiez'));
  const c = ok(await admin('varmero.odswiez'));
  assert.equal(b.sprawdzoneUrzadzenia + c.sprawdzoneUrzadzenia, 4);
  const wpisy = ok(await admin('rejestr')).wpisy;
  assert.equal(wpisy.filter((w) => w.urzadzenieSprawdzono).length, 6, 'po trzech przebiegach każde urządzenie sprawdzone');
  assert.equal(wpisy.filter((w) => !w.model).length, 0);
});

test('analiza poprawnego protokołu: jedno pewne zlecenie, bez błędów, propozycje', async () => {
  const { admin, dodajOdczyt, wywolaniaClaude } = await przygotuj();
  const { inst } = await konfiguracjaPodstawowa(admin);
  const plik = pdf('t1');
  dodajOdczyt(plik, odczytPoprawny());
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 21a gm.Testowo.pdf', pdfBase64: plik.toString('base64') }));
  assert.equal(a.wybranyTaskId, 't1');
  const k = a.kandydaci.find((x) => x.taskId === 't1');
  assert.equal(k.ocena.zgodnosc.snWewn, 'tak');
  assert.equal(k.ocena.zgodnosc.klient, 'tak');
  assert.equal(k.ocena.mozna, true);
  assert.equal(a.kandydaci.find((x) => x.taskId === 't5').ocena.mozna, false, 'zlecenie naprawy pod tym samym adresem jest odrzucone');
  assert.deepEqual(a.problemyDokumentu.filter((p) => p.poziom === 'blad'), []);
  assert.deepEqual(k.problemy.filter((p) => p.poziom === 'blad'), []);
  assert.equal(a.propozycja.instalatorId, inst[1].id, 'Sołtys z podpisu');
  assert.equal(a.propozycja.dataUruchomienia, '2026-05-04');
  assert.equal(a.dane.zgodaZdalnyDostep, 'tak');
  assert.equal(wywolaniaClaude.length, 1);
  assert.equal(wywolaniaClaude[0].model, 'claude-haiku-5-5');
  // ponowna analiza tego samego pliku nie kosztuje drugi raz (pamięć podręczna)
  ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 21a gm.Testowo.pdf', pdfBase64: plik.toString('base64') }));
  assert.equal(wywolaniaClaude.length, 1);
});

test('kontrola: braki w protokole i brak Internetu bez uwagi = błędy z numerem strony', async () => {
  const { admin, dodajOdczyt } = await przygotuj();
  await konfiguracjaPodstawowa(admin);
  const plik = pdf('t2-braki');
  const o = odczytPoprawny({
    klient: pole('Anna Nowak'), ulica_nr: pole('Dolna Wieś 12'), numer_seryjny_wewnetrzny: pole('1111222244'), numery_seryjne_zewnetrzne: [pole('7X000002')],
    jednostka_zewnetrzna: { VPM9008: { stan: 'puste', strona: 1 }, VPM9012: { stan: 'zaznaczone', strona: 1 }, VPM9020: { stan: 'puste', strona: 1 } },
    data_przekazania: pole(null, 'puste', 3), podpis_uzytkownika: { stan: 'brak', strona: 3 }
  });
  o.strony = o.strony.filter((s) => s.rodzaj !== 'konfiguracja');
  o.lista_kontrolna = o.lista_kontrolna.map((x) => (x.id === 'e4' ? { ...x, odpowiedz: 'brak' } : x));
  dodajOdczyt(plik, o);
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 12.pdf', pdfBase64: plik.toString('base64') }));
  assert.equal(a.wybranyTaskId, 't2');
  const bledy = a.problemyDokumentu.filter((p) => p.poziom === 'blad').map((p) => p.tekst).join('\n');
  assert.match(bledy, /Brak strony: strona 2/);
  assert.match(bledy, /Brak daty przekazania/);
  assert.match(bledy, /Brak podpisu użytkownika/);
  assert.match(bledy, /różnicowo-prądowy/);
  assert.equal(a.problemyDokumentu.find((p) => /podpisu użytkownika/.test(p.tekst)).strona, 3);
  const k = a.kandydaci.find((x) => x.taskId === 't2');
  assert.match(k.problemy.filter((p) => p.poziom === 'blad').map((p) => p.tekst).join(), /Internet/, 'pompa offline, brak uwagi');
  // ta sama sytuacja, ale z uwagą o braku Internetu na protokole -> tylko ostrzeżenie
  const plik2 = pdf('t2-uwaga');
  dodajOdczyt(plik2, { ...o, uwagi: pole('Brak internetu w budynku', 'pewne', 3), uwagi_brak_internetu: true });
  const b = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 12.pdf', pdfBase64: plik2.toString('base64') }));
  const k2 = b.kandydaci.find((x) => x.taskId === 't2');
  assert.equal(k2.problemy.some((p) => p.poziom === 'blad' && /Internet/.test(p.tekst)), false);
});

test('niejednoznaczny adres: bez numerów seryjnych aplikacja nie wybiera zlecenia sama', async () => {
  const { admin, dodajOdczyt } = await przygotuj();
  await konfiguracjaPodstawowa(admin);
  const plik = pdf('dwuznaczny');
  dodajOdczyt(plik, odczytPoprawny({ numer_seryjny_wewnetrzny: pole(null), numery_seryjne_zewnetrzne: [], ulica_nr: pole('21A'), miejscowosc: pole(null), klient: pole(null) }));
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'protokol 21A.pdf', pdfBase64: plik.toString('base64') }));
  assert.equal(a.wybranyTaskId, null);
  assert.ok(a.powodBrakuWyboru);
});

test('zamknięte / zakończone zlecenie nie jest obsługiwane jako nowe', async () => {
  const { admin, dodajOdczyt } = await przygotuj();
  await konfiguracjaPodstawowa(admin);
  const plik = pdf('t4');
  dodajOdczyt(plik, odczytPoprawny({ numer_seryjny_wewnetrzny: pole('1111222266'), numery_seryjne_zewnetrzne: [pole('7X000004')], ulica_nr: pole('Lipowa 7'), klient: pole('Ewa Wiśniewska') }));
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Lipowa 7.pdf', pdfBase64: plik.toString('base64') }));
  const k = a.kandydaci.find((x) => x.taskId === 't4');
  assert.equal(k.ocena.mozna, false);
  assert.match(k.ocena.powodBlokady, /zamknięte/);
});

test('odbiór: PDF na Dysk, rejestr i zapis w tabeli inwestycji (tylko jedna komórka)', async () => {
  const s = await przygotuj();
  const { admin, dodajOdczyt, arkusz, zmienArkusz, google } = s;
  const { inst, inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  // na Dysku jest już folder adresu zapisany inaczej niż w tabeli – aplikacja ma go użyć, a nie zakładać drugi
  google.dodajFolder('FOLDERTESTOWO000000000001', 'Testowo', FOLDER);
  google.dodajFolder('FOLDERADRESU0000000000001', 'Dolna Wieś 21a', 'FOLDERTESTOWO000000000001');
  google.dodajFolder('FOLDERINNY000000000000001', 'Dolna Wieś Kolonia 21a', 'FOLDERTESTOWO000000000001');
  const plik = pdf('t1');
  dodajOdczyt(plik, odczytPoprawny());
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 21a gm.Testowo.pdf', pdfBase64: plik.toString('base64') }));
  const k = a.kandydaci.find((x) => x.taskId === 't1');
  const dane = {
    pdfBase64: plik.toString('base64'), taskId: 't1', nrZlecenia: k.nrZlecenia, inwestycjaId: inw.id, instalatorId: inst[0].id,
    dataOtrzymania: '2026-12-22', dataUruchomienia: '2026-05-04', problemy: a.problemyDokumentu.concat(k.problemy), klient: 'Jan Kowalski', model: 'VPM 9020'
  };
  const przed = JSON.stringify(arkusz());
  // formuła poprzedniej wersji w nagłówku kolumny H: zapis odmówiony, nic nie zmienione
  const r0 = ok(await admin('protokol.zarejestruj', dane));
  assert.equal(r0.arkusz.status, 'zajete');
  assert.match(r0.arkusz.powod, /formułą poprzedniej wersji/);
  assert.equal(JSON.stringify(arkusz()), przed, 'tabela nietknięta');
  assert.equal((await admin('inwestycje.przygotujKolumne', { id: inw.id })).ok, false, 'bez potwierdzenia nie zmieniamy tabeli');
  // chroniony wiersz nagłówków (konto spoza edytujących zakres): czytelny komunikat, tabela nietknięta
  zmienArkusz((a) => { a.karty.find((k) => k.komorki.length > 3).chronioneWiersze = [1]; });
  const przedOchrona = JSON.stringify(arkusz());
  const ch = await admin('inwestycje.przygotujKolumne', { id: inw.id, potwierdzam: true });
  assert.equal(ch.ok, false);
  assert.equal(ch.kod, 'arkusz_chroniony');
  assert.match(ch.blad, /jest w tabeli chroniona.*Dane → Chroń arkusze i zakresy/);
  assert.equal(JSON.stringify(arkusz()), przedOchrona);
  zmienArkusz((a) => { a.karty.forEach((k) => { delete k.chronioneWiersze; }); });
  const pk = ok(await admin('inwestycje.przygotujKolumne', { id: inw.id, potwierdzam: true }));
  assert.equal(pk.zmieniono, true);
  assert.equal(pk.naglowek, 'Varmero · instalator i odbiór');
  const r1 = ok(await admin('protokol.zarejestruj', { ...dane, zastapPoprzedni: true }));
  assert.equal(r1.rekord.etap, 'otrzymany');
  assert.equal(r1.rekord.instalator, 'Kowalewski');
  assert.equal(r1.rekord.wykonawca, 'FlexiPower');
  assert.equal(r1.rekord.kompletnosc, 'kompletny');
  assert.equal(r1.arkusz.status, 'zapisano', JSON.stringify(r1.arkusz));
  assert.equal(r1.arkusz.komorka, 'H3');
  assert.equal(r1.arkusz.tekst, 'Kowalewski – 22.12.2026');
  // tabela: tylko H3 i nagłówek H1 zmienione, ręczny wpis biura w H5 nietknięty
  const pc = arkusz().karty.find((x) => x.nazwa === 'pompy ciepła').komorki;
  assert.equal(pc[2][7], 'Kowalewski – 22.12.2026');
  assert.equal(pc[2][4], 'Dolna Wieś, 21A');
  assert.equal(pc[0][7], 'Varmero · instalator i odbiór', 'nagłówek po przygotowaniu kolumny');
  assert.equal(pc[4][7], 'Ręczny wpis biura');
  const roznice = [];
  const stare = JSON.parse(przed).karty.find((x) => x.nazwa === 'pompy ciepła').komorki;
  pc.forEach((w, i) => w.forEach((c, j) => { if (JSON.stringify(c) !== JSON.stringify((stare[i] || [])[j] ?? '')) roznice.push(String.fromCharCode(65 + j) + (i + 1)); }));
  assert.deepEqual(roznice, ['H1', 'H3']);
  // PDF na „Dysku” w folderze adresu z tabeli, w podfolderze inwestycji
  assert.equal(r0.pdf.nazwa, 'Dolna Wieś, 21A – protokół uruchomienia Varmero.pdf', 'folder i nazwa wg adresu z tabeli');
  assert.equal(r1.pdf.nazwa, 'Dolna Wieś, 21A – protokół uruchomienia Varmero (2).pdf', 'poprzedni plik nie jest nadpisywany');
  assert.deepEqual(google.plikiWFolderze().sort(), [
    'Protokoły testowe/Testowo/Dolna Wieś 21a/Dolna Wieś, 21A – protokół uruchomienia Varmero (2).pdf',
    'Protokoły testowe/Testowo/Dolna Wieś 21a/Dolna Wieś, 21A – protokół uruchomienia Varmero.pdf'
  ]);
  // ten sam plik drugi raz -> odrzucony; poprawiona wersja tylko z „zastąp poprzedni”
  const dup = await admin('protokol.zarejestruj', { ...dane, zastapPoprzedni: true, taskId: 't2', nrZlecenia: 'U/2026/11/01/2' });
  assert.equal(dup.ok, false);
  assert.equal(dup.kod, 'duplikat');
  const plikPoprawiony = pdf('t1-poprawiony');
  const r2 = await admin('protokol.zarejestruj', { ...dane, pdfBase64: plikPoprawiony.toString('base64'), dataOtrzymania: '2026-12-23' });
  assert.equal(r2.ok, false);
  const r3 = ok(await admin('protokol.zarejestruj', { ...dane, pdfBase64: plikPoprawiony.toString('base64'), dataOtrzymania: '2026-12-23', zastapPoprzedni: true }));
  assert.equal(r3.arkusz.status, 'zapisano', 'wpis aplikacji w tej samej komórce można zaktualizować');
  assert.equal(r3.arkusz.tekst, 'Kowalewski – 23.12.2026');
});

test('bez tokenu Google odbiór nie rusza (prośba o ponowne logowanie), nic nie zapisane', async () => {
  const s = await przygotuj();
  const { admin, dodajOdczyt } = s;
  const { inst, inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  const bezGoogle = await zaloguj(s, 'admin@firma.test', { google: false });
  const plik = pdf('t1');
  dodajOdczyt(plik, odczytPoprawny());
  const r = await bezGoogle('protokol.zarejestruj', {
    pdfBase64: plik.toString('base64'), taskId: 't1', nrZlecenia: 'U/2026/11/01/1', inwestycjaId: inw.id, instalatorId: inst[0].id, dataOtrzymania: '2026-12-22'
  });
  assert.equal(r.ok, false);
  assert.equal(r.kod, 'google_token');
  const wpis = ok(await admin('rejestr')).wpisy.find((w) => w.id === 't1');
  assert.equal(wpis.plikId, '');
});

test('cudzy wpis w tabeli nie jest nadpisywany', async () => {
  const { admin } = await przygotuj();
  const { inst, inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  ok(await admin('inwestycje.przygotujKolumne', { id: inw.id, potwierdzam: true }));
  // t3 (Lipowa 5) ma w tabeli ręczny wpis biura
  const wersja = ok(await admin('rejestr')).wpisy.find((w) => w.id === 't3').wersja;
  const z = ok(await admin('wpis.edytuj', { id: 't3', wersja, zmiany: { instalatorId: inst[1].id, dataOtrzymania: '2026-12-20' } }));
  assert.equal(z.instalator, 'Sołtys');
  const w = ok(await admin('wpis.zapiszWTabeli', { id: 't3' }));
  assert.equal(w.status, 'zajete');
  assert.match(w.powod, /Ręczny wpis biura/);
  // edycja ze starą wersją = konflikt (ktoś zmienił w międzyczasie)
  const stara = await admin('wpis.edytuj', { id: 't3', wersja, zmiany: { uwagi: 'x' } });
  assert.equal(stara.kod, 'konflikt');
});

test('wysyłka do Varmero: tylko z potwierdzeniem, kontrola stanu, plik + notatki + status, weryfikacja', async () => {
  const { admin, dodajOdczyt, zapisyVarmero } = await przygotuj();
  const { inst, inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  const plik = pdf('t1');
  dodajOdczyt(plik, odczytPoprawny());
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 21a gm.Testowo.pdf', pdfBase64: plik.toString('base64') }));
  ok(await admin('protokol.zarejestruj', {
    pdfBase64: plik.toString('base64'), taskId: 't1', nrZlecenia: 'U/2026/11/01/1', inwestycjaId: inw.id, instalatorId: inst[0].id,
    dataOtrzymania: '2026-12-22', problemy: a.problemyDokumentu
  }));
  assert.equal((await admin('protokol.wyslij', { id: 't1' })).ok, false, 'bez potwierdzenia nic nie idzie');
  assert.equal(zapisyVarmero.length, 0);
  const w = ok(await admin('protokol.wyslij', { id: 't1', potwierdzam: true, notatka: 'brak uwag', notatkaWewn: 'brak uwag', zgodaMonitorowanie: true, zgodaZdalnyDostep: true }));
  assert.equal(w.ok, true, w.komunikat);
  assert.equal(w.status, 'ts_completed');
  assert.deepEqual(zapisyVarmero.map((x) => x.akcja), ['InitUpload', 'UploadChunk', 'UploadFinish', 'Task/Update', 'SetDeviceConsent']);
  assert.equal(zapisyVarmero[0].originalName, 'Dolna Wieś 21A gm. Testowo.pdf');
  assert.equal(zapisyVarmero[0].taskId, 't1');
  assert.equal(zapisyVarmero[1].bajty, plik.length, 'do portalu poszedł cały plik z Dysku');
  const upd = zapisyVarmero.find((x) => x.akcja === 'Task/Update');
  assert.deepEqual({ ...upd, akcja: undefined }, { akcja: undefined, id: 't1', taskStatusKey: 'ts_completed', notes: 'brak uwag', internalNotes: 'brak uwag', installationStatusKey: 'launched_permanently', remoteService: false });
  // drugi raz -> zlecenie już „Zakończone”, nic nie wysłano
  const n = zapisyVarmero.length;
  const ponownie = await admin('protokol.wyslij', { id: 't1', potwierdzam: true });
  assert.equal(ponownie.ok, false);
  assert.match(ponownie.blad, /Zakończone/);
  assert.equal(zapisyVarmero.length, n);
  const wpis = ok(await admin('rejestr')).wpisy.find((x) => x.id === 't1');
  assert.equal(wpis.etap, 'oczekuje_oem');
  assert.equal(wpis.zrodlo, 'aplikacja');
});

test('protokół z brakami nie idzie do Varmero bez świadomego potwierdzenia', async () => {
  const { admin, dodajOdczyt, zapisyVarmero } = await przygotuj();
  const { inst, inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  const plik = pdf('t1-braki');
  dodajOdczyt(plik, odczytPoprawny({ podpis_serwisu: { stan: 'brak', strona: 3 } }));
  const a = ok(await admin('protokol.analizuj', { nazwaPliku: 'Dolna Wieś 21a.pdf', pdfBase64: plik.toString('base64') }));
  const r = ok(await admin('protokol.zarejestruj', {
    pdfBase64: plik.toString('base64'), taskId: 't1', nrZlecenia: 'U/2026/11/01/1', inwestycjaId: inw.id, instalatorId: inst[0].id,
    dataOtrzymania: '2026-12-22', problemy: a.problemyDokumentu
  }));
  assert.equal(r.rekord.kompletnosc, 'braki');
  assert.equal(r.rekord.etap, 'do_poprawy');
  const w = await admin('protokol.wyslij', { id: 't1', potwierdzam: true });
  assert.equal(w.ok, false);
  assert.equal(w.kod, 'braki');
  assert.equal(zapisyVarmero.length, 0);
});

test('rozliczenie: zgoda OEM osobno od weryfikacji, faktura dopiero po zgodzie; zestawienie z danymi z tabeli', async () => {
  const { admin } = await przygotuj();
  const { inw } = await konfiguracjaPodstawowa(admin);
  ok(await admin('varmero.odswiez'));
  const f = await admin('rozliczenie.hurtem', { rodzaj: 'faktura', ids: ['t4'], nrFaktury: 'FV/1/2026' });
  assert.equal(f.ok, false, 'zweryfikowany przez OEM to jeszcze nie zgoda na fakturę');
  ok(await admin('rozliczenie.hurtem', { rodzaj: 'zestawienie', ids: ['t3', 't4'], data: '2026-12-22' }));
  ok(await admin('rozliczenie.hurtem', { rodzaj: 'zgoda', ids: ['t4'], data: '2026-12-28' }));
  ok(await admin('rozliczenie.hurtem', { rodzaj: 'faktura', ids: ['t4'], nrFaktury: 'FV/1/2026' }));
  const wpisy = Object.fromEntries(ok(await admin('rejestr')).wpisy.map((w) => [w.id, w]));
  assert.equal(wpisy.t3.etap, 'zestawienie_oem');
  assert.equal(wpisy.t4.etap, 'zafakturowane');
  const z = ok(await admin('zestawienie.dane', { inwestycjaId: inw.id }));
  const t3 = z.wiersze.find((w) => w.id === 't3');
  assert.equal(t3.excel.adres, 'Testowo, Lipowa 5', 'adres jak w tabeli inwestycji');
  assert.equal(t3.excel.klient, 'Piotr Zieliński');
  assert.equal(t3.excel.gmina, 'Testowo', 'gmina w pisowni z inwestycji (w Varmero: „Testowo ”)');
  assert.equal(z.oem.email, 'weryfikator@oem.test');
});

test('historia operacji zapisuje kto i co zrobił, bez haseł', async () => {
  const { admin } = await przygotuj();
  await konfiguracjaPodstawowa(admin);
  const h = ok(await admin('historia', { ile: 50 }));
  assert.ok(h.some((x) => x.akcja === 'nowa inwestycja' && x.kto === 'admin@firma.test'));
  assert.ok(h.some((x) => x.akcja === 'zmiana ustawień'));
  assert.equal(JSON.stringify(h).includes('atrapa'), false, 'wartości ustawień (hasła) nie trafiają do historii');
});

// Czyste funkcje: adresy, osoby, daty, nazwy plików, dopasowanie wiersza, instalator z podpisu.
// Wszystkie adresy i nazwiska są FIKCYJNE (repozytorium jest publiczne).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizuj, rozbijAdres, zgodnoscAdresow, zgodnoscOsob, gminaPasuje, dataZTekstu, dataPL,
  analizujNazwePliku, literaKolumny, numerKolumny, idZLinkuGoogle, tenSamAdres
} from '../serwer/src/narzedzia.js';
import { dopasujWiersz, idArkuszaZLinku } from '../serwer/src/arkusze.js';
import { zaproponujInstalatora } from '../serwer/src/protokol.js';

test('normalizacja i rozbijanie adresów', () => {
  assert.equal(normalizuj('ul. Wiejska 48, Łąkowo'), 'wiejska 48 lakowo');
  assert.deepEqual(rozbijAdres('Testowo, Polna 13'), { slowa: ['testowo', 'polna'], numer: '13', alternatywne: [] });
  assert.deepEqual(rozbijAdres('Dolna Wieś Kolonia, 16 A'), { slowa: ['dolna', 'wies', 'kolonia'], numer: '16a', alternatywne: [] });
  assert.deepEqual(rozbijAdres('99-999 Łąkowo Drugie 17'), { slowa: ['lakowo', 'drugie'], numer: '17', alternatywne: [] });
  assert.deepEqual(rozbijAdres('STARA WIEŚ 91A (prawidłowo 91H)'), { slowa: ['stara', 'wies'], numer: '91a', alternatywne: ['91h'] });
  assert.equal(rozbijAdres('Górki bn').numer, 'bn');
});

test('zgodność adresów: numer musi się zgadzać, słowa z tolerancją literówki', () => {
  assert.equal(zgodnoscAdresow('Polna 13', 'Testowo, Polna 13'), 1);
  assert.equal(zgodnoscAdresow('Dolna Wieś 21A', 'Dolna Wieś 21a gm.Testowo'), 1);
  assert.equal(zgodnoscAdresow('Brzozowa 21A', 'Brzozova 21A'), 1);     // literówka z pisma
  assert.equal(zgodnoscAdresow('Brzozowa 21A', 'Brzozowa 21'), 0);
  assert.equal(zgodnoscAdresow('Lipowa 5', 'Polna 5'), 0);
  assert.equal(zgodnoscAdresow('Łąkowo 1062', 'Łąkowo 362 (1062)'), 1, 'numer z dopisku biura w nawiasie');
  assert.equal(zgodnoscAdresow('Łąkowo 362', 'Łąkowo 362 (1062)'), 1);
  assert.equal(zgodnoscAdresow('Leśna 56', 'Leśna 56 ( Zalesie 194)'), 1);
  assert.equal(zgodnoscAdresow('Łąkowo 63', 'Łąkowo 63A'), 0, '63 to nie 63A');
});

test('ten sam adres folderu (bez dublowania folderów na Dysku)', () => {
  assert.equal(tenSamAdres('Polna, 5', 'Polna 5'), true);
  assert.equal(tenSamAdres('Testowo, Lipowa 5', 'Lipowa 5', ['Testowo']), true);
  assert.equal(tenSamAdres('Dolna Wieś 21 A', 'Dolna Wieś, 21A'), true);
  assert.equal(tenSamAdres('Górna Wieś 17', 'Górna Wieś Kolonia 17'), false, 'inna miejscowość');
  assert.equal(tenSamAdres('Polna 5', 'Polna 6'), false);
  assert.equal(tenSamAdres('Polna 5', 'Lipowa 5'), false);
  assert.equal(tenSamAdres('Testowo 12', 'Nowa Wieś 12', ['Testowo']), false);
});

test('zgodność osób i gmin', () => {
  assert.equal(zgodnoscOsob('Jan Kowalski', 'Jan i Maria Kowalscy') >= 0.5, true);
  assert.equal(zgodnoscOsob('Tomasz Jabłoński', 'Tomasz Jablonski'), 1);
  assert.equal(zgodnoscOsob('Anna Nowak', 'Piotr Zieliński'), 0);
  assert.equal(gminaPasuje('Łęczyca ', ['Leczyca']), true);
  assert.equal(gminaPasuje('KAMIEŃSK', ['Kamieńsk']), true);
  assert.equal(gminaPasuje('Biała', ['Galewice']), false);
});

test('daty z pisma', () => {
  assert.equal(dataZTekstu('04.05.26'), '2026-05-04');
  assert.equal(dataZTekstu('4.5.2026'), '2026-05-04');
  assert.equal(dataZTekstu('2026-05-04'), '2026-05-04');
  assert.equal(dataZTekstu('31.02.26'), '');
  assert.equal(dataZTekstu('maj'), '');
  assert.equal(dataPL('2026-12-22'), '22.12.2026');
});

test('nazwa pliku protokołu', () => {
  const a = analizujNazwePliku('Dolna Wieś 21a  gm.Testowo.pdf');
  assert.equal(a.gmina, 'Testowo');
  assert.equal(a.adres, 'Dolna Wieś 21a');
  assert.equal(a.numer, '21a');
  assert.equal(a.czytelna, true);
  const b = analizujNazwePliku('Testowo, Polna 7.pdf');
  assert.equal(b.numer, '7');
  assert.equal(b.gmina, '');
  const c = analizujNazwePliku('Skan_2026_12_01.pdf');
  assert.equal(c.czytelna, false);
  const d = analizujNazwePliku('Protokół uruchomienia Dolna Wieś Kolonia 32 (gmina Testowo).pdf');
  assert.equal(d.gmina, 'Testowo');
  assert.equal(d.numer, '32');
  assert.equal(d.adres, 'Dolna Wieś Kolonia 32');
});

test('dopasowanie wiersza tabeli: adres bez numeru (bn), dwa wiersze z tym samym adresem', () => {
  const wiersze = [
    { wiersz: 50, klient: 'Adam T.', adres: 'Górki bn' }, { wiersz: 10, klient: 'Roman T.', adres: 'Górki, 79' },
    { wiersz: 21, klient: 'Maria T.', adres: 'Lipowo Małe , 11' }, { wiersz: 78, klient: 'Jan Testowy', adres: 'Lipowo Małe, 11' }
  ];
  assert.equal(dopasujWiersz(wiersze, { adres: 'Górki bn', ulica: 'Górki', nrDomu: 'bn' }).wiersz, 50);
  assert.equal(dopasujWiersz(wiersze, { adres: 'Lipowo Małe 11', klient: 'Ktoś Inny' }).wiersz, null, 'dwa wiersze, nazwisko nie rozstrzyga');
  assert.equal(dopasujWiersz(wiersze, { adres: 'Lipowo Małe 11', klient: 'Jan Testowy' }).wiersz, 78, 'nazwisko rozstrzyga');
});

test('kolumny arkusza i identyfikatory z linków Google', () => {
  assert.equal(literaKolumny(78), 'BZ');
  assert.equal(numerKolumny('BZ'), 78);
  assert.equal(numerKolumny('A1'), 0);
  const id = '1TestowyArkuszAbCdEfGhIjKlMnOpQrStUvWxYz012';
  assert.equal(idArkuszaZLinku('https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=0'), id);
  assert.equal(idZLinkuGoogle('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUv?usp=sharing'), '1AbCdEfGhIjKlMnOpQrStUv');
  assert.equal(idZLinkuGoogle('https://drive.google.com/drive/u/1/folders/0AAbbCCddEEffGG'), '0AAbbCCddEEffGG');
  assert.equal(idZLinkuGoogle('nie link'), '');
});

test('instalator z podpisu', () => {
  const inst = [
    { id: 'a', imie: 'Paweł', nazwisko: 'Kowalewski' }, { id: 'b', imie: 'Grzegorz', nazwisko: 'Sołtys' },
    { id: 'c', imie: 'Piotr', nazwisko: 'Żabiński' }, { id: 'd', imie: '', nazwisko: 'Łukasiak', aliasy: 'Lukasiak' }
  ];
  assert.equal(zaproponujInstalatora('Sołtys Gregorz', inst), 'b');
  assert.equal(zaproponujInstalatora('P. Kowalewski', inst), 'a');
  assert.equal(zaproponujInstalatora('lukasiak', inst), 'd');
  assert.equal(zaproponujInstalatora('nieczytelny zawijas', inst), null);
});

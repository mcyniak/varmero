// Zestawienie do OEM w formacie plików „Biała PC do FV.xlsx” / „Galewice PC do FV.xlsx”:
// arkusz „Arkusz1”, kolumny L.p. | Gmina | Imię i Nazwisko | Adres | MODEL POMPY | Uwagi,
// Calibri 11, cienkie ramki wszystkich komórek, wyśrodkowanie w pionie i poziomie,
// zawijanie w C–E (i w nagłówkach C–F, pogrubionych), szerokości jak we wzorze,
// wysokość wiersza 15 pkt na każdą linię tekstu (jak 30/45/60 we wzorze), marginesy domyślne Excela.

let exceljs = null;
async function biblioteka() {
  if (!exceljs) {
    await new Promise((ok, zle) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/exceljs.min.js', import.meta.url).href;
      s.onload = ok; s.onerror = () => zle(new Error('Nie udało się wczytać biblioteki Excel.'));
      document.head.append(s);
    });
    exceljs = window.ExcelJS;
  }
  return exceljs;
}

const SZER_DOMYSLNA = 24.42578125;   // defaultColWidth z wzoru Biała
const RAMKA = { style: 'thin', color: { theme: 1 } };
const RAMKI = { top: RAMKA, left: RAMKA, bottom: RAMKA, right: RAMKA };
const CZCIONKA = { name: 'Calibri', size: 11, family: 2, charset: 238, color: { theme: 1 } };

/** Ile linii zajmie tekst w kolumnie o danej szerokości (przybliżenie jak w Excelu, Calibri 11). */
function linie(tekst, szerokosc) {
  const znakow = Math.max(1, Math.floor(szerokosc * 1.05));
  return String(tekst || '').split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / znakow)), 0);
}

/**
 * wiersze: [{ gmina, klient, adres, model, uwagi }]
 * Zwraca ArrayBuffer pliku .xlsx.
 */
export async function zestawienieXlsx(wiersze, { autor = 'FlexiPower Group' } = {}) {
  const ExcelJS = await biblioteka();
  const wb = new ExcelJS.Workbook();
  wb.creator = autor;
  wb.created = new Date();
  const ws = wb.addWorksheet('Arkusz1', {
    properties: { defaultColWidth: SZER_DOMYSLNA, defaultRowHeight: 15 },
    pageSetup: { paperSize: 9, orientation: 'portrait', margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } }
  });
  const najdluzszaGmina = Math.max(5, ...wiersze.map((w) => String(w.gmina || '').length));
  const szer = [4.140625, Math.max(6.7109375, najdluzszaGmina + 1.140625), SZER_DOMYSLNA, SZER_DOMYSLNA, 14.7109375, SZER_DOMYSLNA];
  ws.columns = szer.map((w) => ({ width: w }));

  const naglowki = ['L.p.', 'Gmina', 'Imię i Nazwisko', 'Adres', 'MODEL POMPY', 'Uwagi'];
  const n = ws.getRow(1);
  naglowki.forEach((t, i) => {
    const c = n.getCell(i + 1);
    c.value = t;
    c.font = { ...CZCIONKA, bold: i >= 2 };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: i >= 2 ? true : undefined };
    c.border = RAMKI;
  });

  wiersze.forEach((w, i) => {
    const r = ws.getRow(i + 2);
    const wartosci = [i + 1, w.gmina || '', w.klient || '', w.adres || '', w.model || '', w.uwagi || ''];
    wartosci.forEach((v, j) => {
      const c = r.getCell(j + 1);
      c.value = v === '' ? null : v;
      c.font = { ...CZCIONKA };
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: j >= 2 && j <= 4 ? true : undefined };
      c.border = RAMKI;
    });
    const ileLinii = Math.max(linie(w.klient, szer[2]), linie(w.adres, szer[3]), linie(w.model, szer[4]));
    if (ileLinii > 1) r.height = 15 * ileLinii;
  });
  return wb.xlsx.writeBuffer();
}

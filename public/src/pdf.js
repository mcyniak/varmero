// Podgląd stron PDF w przeglądarce (pdf.js) – miniatury i duży widok strony z problemem.
import { h, okno } from './ui.js';

let pdfjs = null;
async function biblioteka() {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfjs;
}

/** Otwiera PDF z bufora; zwraca { strony, renderuj(nr, szerokosc) -> dataURL }. */
export async function otworzPdf(bufor) {
  const lib = await biblioteka();
  const dok = await lib.getDocument({ data: new Uint8Array(bufor.slice(0)) }).promise;
  const pamiec = new Map();
  async function renderuj(nr, szerokosc = 900) {
    const klucz = nr + ':' + szerokosc;
    if (pamiec.has(klucz)) return pamiec.get(klucz);
    const strona = await dok.getPage(nr);
    const v1 = strona.getViewport({ scale: 1 });
    const v = strona.getViewport({ scale: szerokosc / v1.width });
    const c = document.createElement('canvas');
    c.width = Math.round(v.width); c.height = Math.round(v.height);
    await strona.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    const url = c.toDataURL('image/jpeg', 0.85);
    c.width = c.height = 0;
    pamiec.set(klucz, url);
    return url;
  }
  return { strony: dok.numPages, renderuj, zamknij: () => dok.destroy() };
}

/** Okno z dużym widokiem strony (z przełączaniem stron i powiększeniem). */
export async function pokazStrone(pdf, nr, tytul) {
  let biezaca = Math.min(Math.max(1, nr || 1), pdf.strony);
  const obraz = h('img', { alt: 'Strona protokołu' });
  const ramka = h('div', { class: 'podglad-strony' }, obraz);
  const etykieta = h('span', { class: 'drobny' });
  async function pokaz() {
    etykieta.textContent = `Strona ${biezaca} z ${pdf.strony}`;
    obraz.src = await pdf.renderuj(biezaca, 1400);
  }
  await okno((zamknij) => {
    const tresc = h('div', { class: 'okno-tresc' },
      h('div', { class: 'wiersz-akcji', style: { justifyContent: 'space-between' } },
        h('h2', {}, tytul || 'Podgląd protokołu'), etykieta),
      ramka,
      h('div', { class: 'okno-przyciski' },
        h('button', { class: 'przycisk duch', onclick: () => ramka.classList.toggle('powiekszony') }, 'Powiększ / pomniejsz'),
        h('button', { class: 'przycisk drugi', onclick: () => { if (biezaca > 1) { biezaca--; pokaz(); } } }, '‹ Poprzednia'),
        h('button', { class: 'przycisk drugi', onclick: () => { if (biezaca < pdf.strony) { biezaca++; pokaz(); } } }, 'Następna ›'),
        h('button', { class: 'przycisk glowny', onclick: () => zamknij() }, 'Zamknij')));
    pokaz();
    return tresc;
  }, { szerokie: true });
}

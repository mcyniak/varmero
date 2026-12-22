// Drobne narzędzia interfejsu: tworzenie elementów, komunikaty, okna, formaty, znaczki.

export function h(tag, atrybuty, ...dzieci) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(atrybuty || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  dodaj(el, dzieci);
  return el;
}

function dodaj(el, dzieci) {
  for (const d of dzieci.flat(Infinity)) {
    if (d == null || d === false) continue;
    el.append(d instanceof Node ? d : document.createTextNode(String(d)));
  }
}

export function wyczysc(el, ...dzieci) { el.replaceChildren(); dodaj(el, dzieci); return el; }

const SCIEZKI = {
  pulpit: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  dodaj: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 18v-6M9 15h6"/>',
  rejestr: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  inwestycje: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>',
  instalatorzy: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.4 3.6 5.2"/>',
  zestawienia: '<path d="M4 4h16v16H4zM4 9h16M4 14h16M9 4v16"/>',
  ustawienia: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  odswiez: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
  chmura: '<path d="M12 13v8M8 17l4-4 4 4"/><path d="M20.4 18.4A5 5 0 0 0 18 9h-1.3A8 8 0 1 0 4 16.3"/>',
  blad: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  uwaga: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  ok: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plik: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  pobierz: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  poczta: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  wyloguj: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  oko: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tabela: '<path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18"/>',
  wyslij: '<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>'
};

export function ikona(nazwa) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = SCIEZKI[nazwa] || '';
  return s;
}

export function komunikat(tekst, typ = '', czas = 4500) {
  const el = h('div', { class: 'komunikat ' + typ, role: typ === 'blad' ? 'alert' : 'status' }, tekst);
  document.getElementById('komunikaty').append(el);
  setTimeout(() => el.remove(), typ === 'blad' ? Math.max(czas, 8000) : czas);
}

export function blad(e) { komunikat(e && e.message ? e.message : String(e), 'blad'); console.error(e); }

/** Okno dialogowe. zawartosc(zamknij) zwraca element; zwraca Promise z wartością przekazaną do zamknij(). */
export function okno(zawartosc, { szerokie = false } = {}) {
  return new Promise((resolve) => {
    const d = h('dialog', { class: 'okno' + (szerokie ? ' szerokie' : '') });
    const zamknij = (w) => { d.close(); d.remove(); resolve(w); };
    d.append(zawartosc(zamknij));
    d.addEventListener('cancel', (e) => { e.preventDefault(); zamknij(null); });
    document.body.append(d);
    d.showModal();
  });
}

export function potwierdz(tytul, tresc, { tak = 'Tak', nie = 'Anuluj', niebezpieczne = false } = {}) {
  return okno((zamknij) => h('div', { class: 'okno-tresc' },
    h('h2', {}, tytul),
    typeof tresc === 'string' ? h('p', {}, tresc) : tresc,
    h('div', { class: 'okno-przyciski' },
      h('button', { class: 'przycisk duch', onclick: () => zamknij(false) }, nie),
      h('button', { class: 'przycisk ' + (niebezpieczne ? 'glowny' : 'glowny'), onclick: () => zamknij(true) }, tak))));
}

/** Odmiana: odmiana(1,'błąd','błędy','błędów') -> '1 błąd', 3 -> '3 błędy', 5 -> '5 błędów'. */
export function odmiana(n, jeden, kilka, wiele) {
  const d = n % 10, s = n % 100;
  return n + ' ' + (n === 1 ? jeden : d >= 2 && d <= 4 && (s < 10 || s >= 20) ? kilka : wiele);
}

export function zl(kwota) { return kwota.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' zł'; }

export function dataPL(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

export function dataCzasPL(iso) {
  if (!iso) return '';
  const d = new Date(iso.length <= 19 && !/Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso);
  if (isNaN(d)) return String(iso);
  return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function dzisISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export const KOLORY_ETAPOW = {
  oczekuje_na_protokol: '', otrzymany: 'info', do_poprawy: 'blad', oczekuje_oem: 'fiolet',
  do_wyjasnienia: 'uwaga', zweryfikowany: 'ok', zestawienie_oem: 'info', zgoda_fv: 'ok', zafakturowane: 'marka'
};

export const KOLORY_STATUSOW = {
  ts_new: '', ts_assigned: '', ts_accepted: '', ts_inprogress: 'uwaga', ts_completed: 'fiolet',
  ts_closed: 'ok', ts_tobesettled: 'info', ts_objections: 'blad', ts_rejected: 'blad'
};

export function znaczek(tekst, kolor = '', ikonaNazwa = null) {
  return h('span', { class: 'znaczek ' + kolor }, ikonaNazwa ? ikona(ikonaNazwa) : null, tekst);
}

export function plikDoPobrania(nazwa, dane, typ) {
  const blob = dane instanceof Blob ? dane : new Blob([dane], { type: typ || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nazwa });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

export function base64ZBufora(buf) {
  const bajty = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bajty.length; i += 0x8000) s += String.fromCharCode.apply(null, bajty.subarray(i, i + 0x8000));
  return btoa(s);
}

export function buforZBase64(b64) {
  const s = atob(b64);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}

export async function sha256(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

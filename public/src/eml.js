// Szkic wiadomości .eml z załącznikiem. Nagłówek „X-Unsent: 1” sprawia, że klasyczny Outlook
// otwiera plik jako NOWĄ, edytowalną wiadomość (do wysłania przez pracownika – aplikacja nic nie wysyła).

function b64Utf8(s) {
  const bajty = new TextEncoder().encode(s);
  let bin = '';
  bajty.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function naglowekUtf8(s) {
  return /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64Utf8(s) + '?=';
}

function linie76(b64) { return b64.replace(/.{1,76}/g, '$&\r\n').trimEnd(); }

function base64Bufora(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

function html(tekst) {
  const esc = tekst.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<html><body style="font-family:Calibri,Arial,sans-serif;font-size:11pt">' +
    esc.split('\n\n').map((p) => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('') + '</body></html>';
}

/** Zwraca tekst pliku .eml. zalacznik: { nazwa, dane: ArrayBuffer, typ } */
export function szkicEml({ do: odbiorca, temat, tresc, zalacznik }) {
  const g1 = 'grn_' + Math.random().toString(36).slice(2), g2 = 'alt_' + Math.random().toString(36).slice(2);
  const czesci = [
    'X-Unsent: 1',
    'To: ' + odbiorca,
    'Subject: ' + naglowekUtf8(temat),
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + g1 + '"',
    '',
    '--' + g1,
    'Content-Type: multipart/alternative; boundary="' + g2 + '"',
    '',
    '--' + g2,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    linie76(b64Utf8(tresc)),
    '--' + g2,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    linie76(b64Utf8(html(tresc))),
    '--' + g2 + '--',
    ''
  ];
  if (zalacznik) {
    const nazwa = naglowekUtf8(zalacznik.nazwa);
    czesci.push('--' + g1,
      'Content-Type: ' + (zalacznik.typ || 'application/octet-stream') + '; name="' + nazwa + '"',
      'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment; filename="' + nazwa + '"',
      '',
      linie76(base64Bufora(zalacznik.dane)),
      '');
  }
  czesci.push('--' + g1 + '--', '');
  return czesci.join('\r\n');
}

export function trescDoOem({ gmina, inwestycja, liczba, nadawca }) {
  return [
    'Dzień dobry,',
    '',
    `w załączeniu przesyłam zestawienie uruchomień pomp ciepła Varmero wykonanych w ramach inwestycji ${inwestycja}` +
      (gmina && gmina !== inwestycja ? ` (gm. ${gmina})` : '') + ` – łącznie ${liczba} ${liczba === 1 ? 'adres' : (liczba % 10 >= 2 && liczba % 10 <= 4 && (liczba % 100 < 10 || liczba % 100 >= 20) ? 'adresy' : 'adresów')}.` +
      ' Zestawienie obejmuje uruchomienia wykonane przez FlexiPower Group oraz przez naszego podwykonawcę; protokoły pierwszego uruchomienia zostały dodane w portalu serwis.varmero.pl.',
    '',
    'Uprzejmie proszę o weryfikację i potwierdzenie, które adresy możemy ująć w fakturze za uruchomienia. Jeśli do któregokolwiek protokołu są uwagi, proszę o informację – uzupełnimy braki.',
    '',
    'Z poważaniem',
    nadawca || '',
    'FlexiPower Group'
  ].join('\n');
}

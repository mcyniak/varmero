'use strict';
const shortcut=document.getElementById('shortcut');
const url=shortcut.getAttribute('href');
document.getElementById('export').onclick=()=>{
 const file='<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Protokoły Varmero</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n<DT><A HREF="'+url+'">Protokoły Varmero</A>\n</DL><p>';
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([file],{type:'text/html;charset=utf-8'}));
 a.download='Protokoly-Varmero-zakladka.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
function help(){
 const el=document.getElementById('hint');
 document.querySelector('.backup').open=true;
 el.textContent='W Chrome otwórz menedżer zakładek (Ctrl + Shift + O) i wybierz ⋮ → Importuj zakładki. Wskaż pobrany plik HTML.';
 el.focus();
}
shortcut.addEventListener('click',e=>{e.preventDefault();document.getElementById('export').click();help()});
shortcut.addEventListener('dragend',e=>{
 const hint=document.getElementById('hint');
 if(e.dataTransfer?.dropEffect==='none'){
  hint.textContent='Sprawdź pasek zakładek. Jeśli skrótu tam nie ma, kliknij przycisk powyżej, aby pobrać plik HTML i zaimportować zakładkę.';
  document.querySelector('.backup').open=true;
 }else hint.textContent='Sprawdź zakładkę na liście Urządzenia → Serwis w Varmero. Wybierz „Test wyszukiwania bez PDF”.';
});
document.getElementById('try').onclick=()=>panelVarmero(true);
document.getElementById('faq').onclick=()=>{const el=document.querySelector('.questions details');el.open=true;el.scrollIntoView({behavior:'smooth'})};

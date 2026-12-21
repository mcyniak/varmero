'use strict';
const shortcut=document.getElementById('shortcut');
const url="javascript:"+encodeURIComponent("void (function(){"+varmeroAction.toString()+"\n("+panelVarmero.toString()+")(false)})();");
shortcut.href=url;
document.getElementById('export').onclick=()=>{
 const file='<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Protokoły Varmero</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n<DT><A HREF="'+url+'">Protokoły Varmero</A>\n</DL><p>';
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([file],{type:'text/html;charset=utf-8'}));
 a.download='Protokoly-Varmero-zakladka.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
function help(){
 const el=document.getElementById('hint');
 el.textContent='Przytrzymaj zielony przycisk i przeciągnij go na pasek zakładek u góry przeglądarki. Potem otwórz Varmero i kliknij zapisaną zakładkę.';
 el.focus();
}
shortcut.addEventListener('click',e=>{e.preventDefault();help()});
document.getElementById('try').onclick=()=>panelVarmero(true);
document.getElementById('faq').onclick=()=>{const el=document.querySelector('.questions details');el.open=true;el.scrollIntoView({behavior:'smooth'})};

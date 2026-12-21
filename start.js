'use strict';
const shortcut=document.getElementById('shortcut');
const url="javascript:"+encodeURIComponent("void (function(){"+varmeroAction.toString()+"\n("+panelVarmero.toString()+")(false)})();");
shortcut.href=url;
function help(){
 const el=document.getElementById('hint');
 el.textContent='Przytrzymaj zielony przycisk i przeciągnij go na pasek zakładek u góry przeglądarki. Potem otwórz Varmero i kliknij zapisaną zakładkę.';
 el.focus();
}
shortcut.addEventListener('click',e=>{e.preventDefault();help()});
document.getElementById('try').onclick=()=>panelVarmero(true);
document.getElementById('faq').onclick=()=>{const el=document.querySelector('details');el.open=true;el.scrollIntoView({behavior:'smooth'})};

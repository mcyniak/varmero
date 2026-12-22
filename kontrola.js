function scanControl(root){
 const $=id=>root.getElementById(id);
 const zones=[
  'Dane użytkownika, kontakt i adres są zgodne ze zleceniem.',
  'Widać modele, numery seryjne obu jednostek, czynnik i tryby pracy.',
  'Konfiguracja instalacji, obiegi i zabezpieczenia są uzupełnione w odpowiednim zakresie.',
  'Sprawdzono odpowiedzi dotyczące montażu, fundamentu i hydrauliki.',
  'Sprawdzono elektrykę, komunikację, uwagi i przekazanie do eksploatacji.',
  'Data oraz podpisy użytkownika i firmy serwisowej są czytelne.'
 ];
 const box=$('audit');
 let valid=false;
 function reset(){valid=false;box.hidden=true;box.replaceChildren()}
 function ready(){return valid&&zones.every((_,i)=>$('z'+i)?.checked)}
 async function inspect(file){
  reset();box.hidden=false;box.textContent='Sprawdzam strony PDF lokalnie…';
  let task;
  try{
   if(!window.fpReader3){
    await new Promise((ok,fail)=>{
     const s=document.createElement('script');
     s.src='https://mcyniak.github.io/varmero/czytnik-3.js';
     s.crossOrigin='anonymous';s.referrerPolicy='no-referrer';
     s.integrity='sha384-BmIKm5MzBQMWK1kNZdN5z/eojdoP/HPyTa5AX0fXRyf5t/J5n2wQJAnkXM/eEji6';
     s.onload=()=>{s.remove();ok()};s.onerror=()=>{s.remove();fail(Error())};document.head.append(s);
    });
   }
   task=window.fpReader3({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,useWasm:false,maxImageSize:36000000,stopAtErrors:true});
   task.onPassword=()=>task.destroy();
   const doc=await task.promise,n=doc.numPages;
   box.innerHTML='<b id="verdict" role="status"></b><details><summary>Obejrzyj skan i sprawdź pola wzoru</summary><div id="pages"></div></details><div class="stack" id="zones"></div>';
   const problems=[];
   if(n<4)problems.push('Wzór PU/VPM/06/2025 ma 4 części. Brakuje stron.');
   if(n>12)problems.push('Ponad 12 stron. Wybierz osobny protokół dla jednego adresu.');
   const seen=new Set();let hasInk=0;
   for(let i=1;i<=n&&n<=12;i++){
    const p=await doc.getPage(i),v=p.getViewport({scale:1});
    const view=p.getViewport({scale:Math.min(950/v.width,1450/v.height)});
    const c=document.createElement('canvas');c.width=Math.ceil(view.width);c.height=Math.ceil(view.height);
    const ctx=c.getContext('2d',{willReadFrequently:true});
    await p.render({canvasContext:ctx,viewport:view}).promise;
    const px=ctx.getImageData(0,0,c.width,c.height).data;
    let dark=0,hash=1;
    for(let k=0;k<px.length;k+=16){if(px[k+1]<180)dark++;hash=Math.imul(hash^px[k+1],16777619)}
    if(dark<c.width*c.height*.001)problems.push('Strona '+i+' jest pusta lub nieczytelna.');
    else if(!seen.has(hash))hasInk++;
    seen.add(hash);
    const desc=document.createElement('b');desc.textContent='Strona '+i+' z '+n+' · kliknij, aby powiększyć';
    c.style.cssText='width:100%;display:block;cursor:zoom-in';
    c.onclick=()=>{c.style.width=c.style.width==='100%'?'950px':'100%'};
    $('pages').append(desc,c);p.cleanup();
   }
   if(n<=12&&hasInk<4&&n>=4)problems.push('Mniej niż 4 różne czytelne strony. Sprawdź duplikaty.');
   if(n===4&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('')==='d45619a632190ec932a1f3f3c39310cf0c1099dc8f701eb9b97fde13ce98f596')problems.push('To niewypełniony wzór. Wybierz podpisany skan.');
   valid=!problems.length;
   $('verdict').textContent=valid?'PDF · '+n+' str. · kontrola techniczna poprawna. Sprawdź treść i podpisy poniżej.':problems.join(' ');
   if(valid)$('zones').innerHTML=zones.map((z,i)=>'<label class="check"><input type="checkbox" id="z'+i+'">'+z+'</label>').join('');
   if(!valid)$('verdict').style.color='#973e08';
  }catch{box.textContent='Nie można sprawdzić PDF. Wybierz czytelny skan bez hasła i sprawdź połączenie. Dołączanie zablokowane.'}
  finally{if(task)await task.destroy().catch(()=>{})}
 }
 return {reset,ready,inspect};
}

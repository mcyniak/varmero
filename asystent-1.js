(function(){async function varmeroAction(q){
 'use strict';
 function stop(message){throw Object.assign(Error(message),{publicMessage:message})}
 function must(test,message){if(!test)stop(message)}
 const clean=v=>String(v||'').trim().normalize('NFC').toLowerCase().replace(/\s+/g,' ');
 const street=v=>clean(v).replace(/^(ul\.?|ulica)\s+/,'').replace(/^(?:-|—|brak|brak ulicy)$/,'');
 const number=v=>clean(v).replace(/\s/g,'');
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const one=s=>document.querySelector(s);
 const all=s=>Array.from(document.querySelectorAll(s));
 const shown=n=>n&&n.getClientRects().length>0;
 const columns=['systemNumber','taskTypeKey','titleKey','taskStatusKey','city','street','houseNumber','postCode'];
 function inspect(){
  must(location.origin==='https://serwis.varmero.pl','Nieprawidłowa domena.');
  const t=one('table#repairListTable');
  must(shown(t),'Zaloguj się i otwórz Urządzenia → Serwis w Varmero.');
  const cols=Array.from(t.querySelectorAll('thead th[data-field]'),n=>n.dataset.field);
  must(columns.every(k=>cols.includes(k)),'Pokaż kolumny numeru zlecenia, typu, tytułu, statusu i pełnego adresu w Varmero.');
  const rows=Array.from(t.querySelectorAll('tbody > tr'),tr=>Object.fromEntries([['tr',tr],...columns.map(c=>[c,tr.cells[cols.indexOf(c)]?.innerText.trim()||''])]));
  const pages=t.closest('.tableContainer')?.querySelectorAll('nav.pagination li');
  const more=pages?.length!==5||pages[2].textContent.trim()!=='1'||!pages[3].classList.contains('disabled');
  const filters=t.querySelectorAll('thead .searchableRow > th');
  const filter=k=>filters[cols.indexOf(k)]?.querySelector('input[type=search]');
  const loading=t.classList.contains('tableLoading')||!!t.querySelector('.dataLoading');
  return {rows,more,loading,filter}
 }
 function eligible(row){
  return /^(uruchomienie|pierwsze uruchomienie)$/.test(clean(row.taskTypeKey))&&
   clean(row.titleKey)==='pierwsze uruchomienie'&&
   ['przypisano','przypisane','przypisany','w trakcie','w trakcie realizacji'].includes(clean(row.taskStatusKey))&&!!row.systemNumber;
 }
 function matches(r,q){
  return clean(r.city)===clean(q.city)&&number(r.houseNumber)===number(q.houseNumber)&&
   (street(q.street)?street(r.street)===street(q.street):!street(r.street)||street(r.street)===street(q.city))&&
   (!q.postCode||clean(r.postCode)===clean(q.postCode));
 }
 function input(el,value){
  must(el&&!el.disabled&&!el.readOnly,'Pole jest niedostępne.');
  el.value=value;
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
 }
 const addr=['city','street','houseNumber','postCode'];
 async function waitFor(test,ms,message){
  const limit=Date.now()+ms;
  while(!test()){if(Date.now()>limit)stop(message);await pause(120)}
 }
 const closed=()=>!shown(one('#drawer .drawer'));
 function select(request){
  const state=inspect();
  must(!state.loading,'Trwa aktualizacja listy. Ponów wyszukiwanie.');
  must(addr.every(k=>clean(state.filter(k)?.value)===clean(request[k])),'Zmieniono filtry. Wyszukaj ponownie.');
  const rows=state.rows.filter(r=>matches(r,request)&&eligible(r));
  if(!rows.length&&!state.more){
   const closedRows=state.rows.filter(r=>matches(r,request)&&clean(r.titleKey)==='pierwsze uruchomienie'&&['zamknięte','zakończono','zakończone','zamknięto'].includes(clean(r.taskStatusKey)));
   if(closedRows.length===1)stop('Zlecenie '+closedRows[0].systemNumber+' ma status „'+closedRows[0].taskStatusKey+'”. PDF nie został wysłany.');
  }
  must(rows.length,'Brak otwartego pierwszego uruchomienia pod dokładnym adresem. Sprawdź adres i pozostałe filtry w Varmero.');
  must(rows.length===1&&!state.more,'Niejednoznaczny wynik lub kilka stron. Doprecyzuj kod pocztowy i sprawdź duplikaty.');
  return rows[0]
 }
 async function find(request){
  must(clean(request.city)&&number(request.houseNumber),'Wpisz miasto i numer.');
  must(closed(),'Zamknij kartę poprzedniego zlecenia w portalu.');
  const s=inspect();
  must(!s.loading,'Poczekaj na załadowanie listy.');
  for(const k of addr){
   const el=s.filter(k);
   must(el,'Brak filtra '+k+'. Sprawdź widoczność kolumn.');
   const v=request[k]||'';
   if(el.value!==v)input(el,v);
  }
  await pause(950);
  await waitFor(()=>!inspect().loading,14000,'Portal nadal ładuje dane.');
  await pause(350);
  const r=select(request);
  return {ref:r.systemNumber,city:r.city,street:r.street,number:r.houseNumber,postcode:r.postCode,status:r.taskStatusKey}
 }
 async function attach(){
  if(q.action==='assigned'){
   const r=select(q);
   must(q.ref===r.systemNumber&&closed()&&/^przypis/i.test(r.taskStatusKey),'Zmieniono status lub otwarto formularz. Ponów wyszukiwanie.');
   r.tr.click();
   return {begin:true}
  }
  must(q.ref&&q.notes?.trim()&&q.internal?.trim(),'Uzupełnij obie notatki.');
  must(q.scan instanceof File && q.scan.size<=30*1024*1024 && (await q.scan.slice(0,5).text())==='%PDF-', 'Wybierz prawidłowy PDF do 30 MB.');
  const check=active=>{
   const r=select(q);
   must(r.systemNumber===q.ref&&(!active||r.tr.classList.contains('active')),'Zmieniono aktywne zlecenie. Wyszukaj ponownie.');
   return r
  };
  must(closed(),'Zamknij otwarty formularz i ponownie wyszukaj adres.');
  check(false).tr.click();
  const button=text=>all('#drawer .saveItemButton, #drawer button').some(n=>shown(n)&&clean(n.innerText)===text);
  const finish=()=>button('uruchomiono poprawnie');
  const begin=()=>button('rozpocznij pracę nad zadaniem');
  await waitFor(()=>finish()||begin(),6000,'Nie widzę formularza. Sprawdź zakładkę Ogólne i status.');
  if(begin())return {begin:true};
  await pause(350);
  const notes=one('#drawer textarea#notes'),internal=one('#drawer textarea#internalNotes'),files=all('#drawer input[type=file]#file-input');
  must(shown(notes)&&shown(internal)&&files.length===1&&!files[0].disabled&&finish(),'Brak wymaganych pól w zakładce Ogólne.');
  check(true);
  for(const [el,v] of [[notes,q.notes],[internal,q.internal]]){
   must(!el.disabled&&!el.readOnly&&(!el.value.trim()||el.value===v),'Formularz zawiera inną notatkę lub jest zablokowany. Sprawdź ręcznie.');
  }
  const names=()=>all('#drawer .file-item .file-name').map(n=>n.textContent.trim());
  must(!names().length&&!files[0].files.length,'W formularzu są już załączniki. Sprawdź je ręcznie.');
  const dt=new DataTransfer();
  dt.items.add(new File([q.scan],q.file,{type:'application/pdf'}));
  input(notes,q.notes);input(internal,q.internal);
  await pause(160);
  check(true);
  must(files[0].isConnected&&notes.isConnected&&internal.isConnected&&notes.value===q.notes&&internal.value===q.internal&&finish()&&!names().length,'Stan formularza się zmienił. Sprawdź notatki w portalu.');
  files[0].files=dt.files;
  files[0].dispatchEvent(new Event('change',{bubbles:true}));
  await waitFor(()=>names().includes(q.file),4000,'Nie potwierdzono nazwy PDF. Sprawdź formularz przed ponowną próbą.');
  check(true);
  return {prepared:true,ref:q.ref};
 }
 try{
  if(q.action==='find')return await find(q);
  if(q.action==='attach'||q.action==='assigned')return await attach();
  if(q.action==='preview'){
   const s=inspect();
   must(closed()&&!s.loading&&addr.every(k=>s.filter(k)&&!s.filter(k).value),'Zamknij szczegóły i wyczyść filtry adresu w Varmero.');
   const rows=s.rows.filter(r=>eligible(r)&&r.city&&r.houseNumber&&r.postCode);
   const item=rows.find(r=>clean(r.taskStatusKey)==='w trakcie')||rows[0];
   must(item,'Brak odpowiedniego otwartego zlecenia na widocznej stronie.');
   const req=Object.fromEntries(addr.map(k=>[k,item[k]]));
   try{
    const hit=await find(req);
    must(hit.ref===item.systemNumber,'Wynik nie jest jednoznaczny.');
    return hit;
   }finally{
    if(closed())for(const k of addr){const el=inspect().filter(k);if(el?.value===req[k]&&el.value)input(el,'')}
   }
  }
  stop('Nieznana operacja.');
 }catch(e){return {error:e.publicMessage||'Sprawdź widok Serwis w Varmero i ponów wyszukiwanie.'}}
}

function panelVarmero(demo){
 'use strict';
 if(!demo){
  if(window.top!==window||location.origin!=='https://serwis.varmero.pl'){alert('Otwórz serwis.varmero.pl i wybierz Urządzenia → Serwis. Kliknij zakładkę dopiero na liście zleceń.');return}
  if(!document.querySelector('#repairListTable')?.getClientRects().length){alert('Najpierw zaloguj się i otwórz Urządzenia → Serwis. Następnie kliknij zakładkę jeszcze raz.');return}
 }
 if(document.getElementById('fp-varmero-dialog'))return;
 const host=document.createElement('div');host.id='fp-varmero-dialog';document.body.appendChild(host);
 const root=host.attachShadow({mode:'closed'});
 root.innerHTML='<style>:host{all:initial}*{box-sizing:border-box}dialog{border:none;border-radius:20px;padding:0;width:min(540px,95vw);max-height:94vh;color:#10293d;background:white;font:14px/1.45 "Segoe UI",sans-serif;box-shadow:0 20px 70px #10293d55;color-scheme:light}dialog::backdrop{background:#0b223d88}header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px;background:#10293d;color:white}header small{color:#8de1cb;font-weight:600;letter-spacing:1px}h2{font-size:21px;margin:2px 0 0}main{padding:20px 22px;display:grid;gap:14px}input,select,button{font:inherit;color:inherit;min-width:0;padding:9px 10px;border:1px solid #bacbd5;border-radius:8px;background:white}input:focus,select:focus,button:focus-visible{outline:2px solid #007b68}label{display:grid;font-size:13px;font-weight:600;gap:4px}input,select{font-weight:400;width:100%;font-size:14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.check{display:flex;align-items:center;gap:10px;font-weight:500;cursor:pointer}.check input{width:17px;height:17px;flex-shrink:0;accent-color:#007360}button{cursor:pointer;font-weight:600}button:disabled{opacity:.55;cursor:default}#close{background:transparent;border:none;font-size:22px;padding:4px 8px}#pick{text-align:center;background:#edf9f5;color:#056257;padding:14px;border:1.5px dashed #7bbaae;overflow-wrap:anywhere}#next{background:#006c60;border-color:#006c60;color:white;padding:11px 16px}footer{position:sticky;bottom:0;background:#f5f8fa;color:#10293d;border-top:1px solid #e1e9ee}p{margin:0;color:#52667c;font-size:13px}#msg{white-space:pre-line;background:#e6f7ef;color:#075e48;padding:13px;border-radius:10px;overflow-wrap:anywhere}#msg.err{background:#fff1dd;color:#80420f}[hidden]{display:none!important}#file{display:none}.stack{display:grid;gap:12px}@media(max-width:420px){.grid{grid-template-columns:1fr}footer{flex-wrap:wrap}}</style>'+
 '<dialog aria-labelledby="heading"><header><div><small>'+(demo?'PRZYKŁAD · DANE FIKCYJNE':'PROTOKOŁY · VARMERO')+'</small><h2 id="heading">Pierwsze uruchomienie</h2></div><button id="close" aria-label="Zamknij">×</button></header>'+
 '<form><main><input id="file" type="file" accept=".pdf,application/pdf"><button type="button" id="pick">Wybierz PDF lub przeciągnij go tutaj</button><p id="tip">Adres możesz wyszukać bez pliku. Sprawdź dane z nazwy PDF. Jeśli adres nie ma ulicy, zostaw to pole puste.</p><button id="testSearch" type="button">Test wyszukiwania bez PDF</button>'+
 '<div class="grid"><label>Miejscowość<input id="city" required maxlength="100"></label><label>Ulica<input id="street" maxlength="120"></label><label>Numer budynku<input id="houseNumber" required maxlength="22"></label><label>Kod pocztowy<input id="postCode" placeholder="Opcjonalnie" pattern="[0-9]{2}-[0-9]{3}"></label></div>'+
 '<div id="msg" role="status" hidden></div><div class="stack" id="details" hidden><label>Pompa podłączona do sieci<select id="net"><option value="">Wybierz odpowiedź</option><option value="yes">Tak</option><option value="no">Nie</option></select></label><label id="offline" class="check" hidden><input type="checkbox" id="offlineOk">Brak połączenia wpisano w protokole.</label><div class="grid"><label>Notatka<input id="notes"></label><label>Notatka wewnętrzna<input id="internal"></label></div><label class="check"><input type="checkbox" id="ok">Sprawdziłem adres, podpisy i kompletność protokołu.</label></div>'+
 '<p id="safe">Samo wyszukanie adresu nie dołącza pliku. Zgody i końcowe zatwierdzenie pozostają po Twojej stronie.</p></main><footer><button type="button" id="cancel">Anuluj</button><button type="submit" id="next">Wyszukaj zlecenie</button></footer></form></dialog>';
 const $=id=>root.getElementById(id),dialog=root.querySelector('dialog'),form=root.querySelector('form');
 const keys=['city','street','houseNumber','postCode'],val=k=>$(k).value.trim();
 let file=null,hit=null,busy=false,done=false;
 function exit(){if(busy)return;dialog.close();host.remove();file=null}
 $('close').onclick=$('cancel').onclick=exit;
 dialog.oncancel=e=>{e.preventDefault();exit()};
 function say(s,error=false){$('msg').hidden=false;$('msg').className=error?'err':'';$('msg').textContent=s;$('msg').scrollIntoView({block:'nearest'})}
 function reset(){
  hit=null;$('details').hidden=true;$('msg').hidden=true;$('next').textContent='Wyszukaj zlecenie';
  $('net').value=$('notes').value=$('internal').value='';$('ok').checked=$('offlineOk').checked=false;$('offline').hidden=true;
 }
 keys.forEach(k=>$(k).oninput=reset);
 async function pick(files){
  if(busy||demo)return;
  reset();file=null;
  $('pick').textContent='Wybierz PDF lub przeciągnij go tutaj';
  const f=files[0];
  if(!f||files.length!==1||!f.name.toLowerCase().endsWith('.pdf')||f.size>30*1024*1024)return say('Wybierz jeden dokument PDF do 30 MB.',true);
  busy=true;
  try{
   if(await f.slice(0,5).text()!=='%PDF-')return say('Ten plik nie jest dokumentem PDF.',true);
   file=f;$('pick').textContent=f.name+' · Zmień plik';
   keys.forEach(k=>$(k).value='');
   const [line,town]=f.name.replace(/\.pdf$/i,'').replace(/_/g,' ').split(/\s+gm(?:ina)?\.?\s*/i);
   const [address,city]=line.split(',').map(x=>x.trim());
   const m=address.match(/^(.+?)\s+(\d+\s*[a-zA-Z]?(?:[\/-]\d+[a-zA-Z]?)?)$/);
   if(m){
    const street=m[1].replace(/^ul\.?\s+/i,'').trim(),place=city||town?.trim();
    const isStreet=!!place||/^ul\.?\s/i.test(m[1]);
    $('city').value=place||(isStreet?'':street);
    $('street').value=isStreet&&street.toLowerCase()!==place?.toLowerCase()?street:'';
    $('houseNumber').value=m[2].replace(/\s/g,'');
   }
   $('city').focus();
  }catch{say('Nie udało się odczytać dokumentu. Wybierz go ponownie.',true)}
  finally{busy=false}
 }
 $('pick').onclick=()=>$('file').click();
 $('file').onchange=e=>pick(e.target.files);
 dialog.ondragover=e=>e.preventDefault();
 dialog.ondrop=e=>{e.preventDefault();pick(e.dataTransfer.files)};
 $('net').onchange=()=>{
  const offline=val('net')==='no';$('offline').hidden=!offline;$('offlineOk').checked=false;
  const offlineText='Brak połączenia z siecią. Odnotowano w protokole.';
  for(const k of ['notes','internal'])if(['',offlineText,'brak uwag'].includes(val(k)))$(k).value=offline?offlineText:val('net')?'brak uwag':'';
 };
 if(demo){
  $('pick').disabled=true;$('pick').textContent='Lipowa 12 gm. Przykład.pdf';
  $('tip').textContent='To interaktywny przykład. Wybierz „Wyszukaj zlecenie”, aby przejść dalej.';
  $('city').value='Przykład';$('street').value='Lipowa';$('houseNumber').value='12';
  keys.forEach(k=>$(k).readOnly=true);
 }
 $('testSearch').hidden=demo;
 $('testSearch').onclick=async()=>{
  if(busy)return;
  reset();
  busy=true;
  const controls=[...form.elements,$('close')];controls.forEach(n=>n.disabled=true);
  say('Sprawdzam jedno z widocznych zleceń. Po teście wyczyszczę filtry adresu.');
  try{
   const r=await varmeroAction({action:'preview'});
   if(r.error)say(r.error,true);
   else say('Test zaliczony. Zlecenie '+r.ref+' · '+r.status+'\n'+[r.city,r.street,r.number,r.postcode].filter(Boolean).join(' ')+'\nNumer zlecenia i adres są zgodne. Nie otwarto formularza.');
  }finally{busy=false;controls.forEach(n=>n.disabled=false)}
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;if(done)return exit();
  if(!demo&&hit&&!file)return say('Wybierz PDF przed przejściem do formularza.',true);
  const a=Object.fromEntries(keys.map(k=>[k,val(k)])),assigned=hit&&/^przypis/i.test(hit.status);
  if(hit&&!assigned){
   if(!val('net')||!val('notes')||!val('internal')||!$('ok').checked)return say('Sprawdź podłączenie do sieci, obie notatki oraz kompletność dokumentu.',true);
   if(val('net')==='no'&&(!$('offlineOk').checked||[val('notes'),val('internal')].some(s=>s.toLowerCase()==='brak uwag')))return say('Potwierdź wpis o braku sieci i uwzględnij go w obu notatkach.',true);
  }
  busy=true;
  const controls=[...form.elements,$('close')].filter(n=>!n.disabled);controls.forEach(n=>n.disabled=true);
  try{
   if(!hit){
    $('next').textContent='Szukam…';
    const r=demo?{ref:'DEMO/01',status:'W trakcie',city:a.city,street:a.street,number:a.houseNumber}:await varmeroAction({...a,action:'find'});
    if(r.error){reset();return say(r.error,true)}
    hit=r;const first=/^przypis/i.test(r.status);
    say([r.ref,r.status].join(' · ')+'\n'+[r.city,r.street,r.number,r.postcode].filter(Boolean).join(' ')+(first?'\nOtwórz zlecenie i po weryfikacji rozpocznij pracę ręcznie. Zamknij szczegóły i ponów wyszukiwanie.':'\nPorównaj z protokołem przed dołączeniem pliku.'));
    $('details').hidden=first;
    $('next').textContent=first?'Otwórz zlecenie':demo?'Pokaż wynik próby':'Uzupełnij i dołącz PDF';
   }else if(demo){
    done=true;$('details').hidden=true;$('next').textContent='Zakończ próbę';$('cancel').hidden=true;
    say('Próba zakończona. W portalu zobaczysz obie notatki i PDF w formularzu. Sprawdź je, zanim samodzielnie zatwierdzisz uruchomienie. Żadne dane nie zostały wysłane.');
   }else{
    $('next').textContent='Otwieram…';
    dialog.close();
    const r=await varmeroAction({...a,ref:hit.ref,action:assigned?'assigned':'attach',notes:val('notes'),internal:val('internal'),file:file.name,scan:file});
    if(r.error){dialog.showModal();reset();say(r.error+' Sprawdź portal przed ponowną próbą.',true)}
    else{host.remove();file=null;if(r.begin)alert('Po sprawdzeniu adresu rozpocznij pracę w Varmero, zamknij szczegóły i ponownie uruchom skrót. PDF nie został dołączony.');else if(r.prepared)alert('PDF dołączony do formularza. Sprawdź dokument, notatki i zgody. Zlecenie nie zostało zatwierdzone.')}
   }
  }catch{if(host.isConnected&&!dialog.open)dialog.showModal();reset();say('Sprawdź formularz w Varmero przed ponowną próbą.',true)}
  finally{busy=false;controls.forEach(n=>n.disabled=false)}
 };
 dialog.showModal();
}

panelVarmero(false)})();

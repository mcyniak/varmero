async function varmeroAction(q){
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
  if(q.action==='history'){
   const s=inspect();
   must(!s.loading&&closed(),'Zamknij szczegóły i poczekaj na załadowanie listy.');
   return {items:s.rows.filter(r=>r.systemNumber&&r.city&&r.houseNumber&&
    s.rows.filter(x=>x.systemNumber===r.systemNumber).length===1&&
    clean(r.titleKey)==='pierwsze uruchomienie'&&
    ['zakończone','zakończono','zakończony','zamknięte','zamknięto','zamknięty'].includes(clean(r.taskStatusKey)))
    .map(r=>({ref:r.systemNumber,city:r.city,street:street(r.street)?r.street:'',number:r.houseNumber,postcode:r.postCode}))};
  }
  if(q.action==='completed'){
   const s=inspect();
   if(s.loading||!closed())return {refs:[]};
   const states=[];const refs=q.pending.filter(p=>{
    const same=s.rows.filter(x=>x.systemNumber===p.ref);
    if(same.length!==1)return false;
    const row=same[0];
    if(!matches(row,p)||clean(row.titleKey)!=='pierwsze uruchomienie')return false;
    const value=clean(row.taskStatusKey);
    const state=['zakończone','zakończony'].includes(value)?'done':value==='zakończono'?'verified':
     ['zamknięte','zamknięto','zamknięty'].includes(value)?'closed':'other';
    states.push({ref:p.ref,state,status:row.taskStatusKey});return state!=='other';
   }).map(p=>p.ref);return {refs,states};
  }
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

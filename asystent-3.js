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

function registerOEM(demo,root){
 'use strict';
 const $=id=>root.getElementById(id);
 const clean=s=>s.trim().replace(/\s+/g,' ').normalize('NFC').toLocaleLowerCase('pl');
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
 const today=()=>new Date().toLocaleDateString('sv-SE');
 const prefix='fp.oem.v2.',key=r=>prefix+'row.'+r.ref;
 const fake={ref:'DEMO/01',portal:'done',g:'Przykład',address:'Lipowa 12',name:'Jan Przykładowy',model:'VPM9008',installer:'Monter testowy',date:today(),remarks:'',stage:'ready'};
 const memory={[key(fake)]:JSON.stringify(fake),[prefix+'to']:'demo@example.invalid'};
 const db=demo?memory:localStorage;
 const rows=()=>Object.keys(db).filter(k=>k.startsWith(prefix+'row.')).map(k=>JSON.parse(db[k])).sort((a,b)=>a.address.localeCompare(b.address,'pl',{numeric:true}));
 const save=r=>{db[key(r)]=JSON.stringify(r)};
 const portalLabels={done:'Zakończone · czeka na weryfikację OEM',verified:'Zakończono · zweryfikowane w portalu',closed:'Zamknięte · sprawdź wynik u OEM',other:'Ponownie otwarte lub inny status'};
 const statusText=r=>[portalLabels[r.portal]||'Pokaż zlecenie i odśwież status',r.stage==='ready'&&!r.portal?'Nie uwzględniono w eksporcie':labels[r.stage]].join(' / ');
 const included=r=>r.stage==='ready'&&['done','verified','closed'].includes(r.portal);
 const labels={pending:'Czeka na zakończenie w Varmero',ready:'Do OEM',sent:'Czeka na odpowiedź OEM',fix:'Do poprawy',approved:'Zgoda na FV',paid:'Zafakturowano'};
 const detail=['g','name','model','installer','date','remarks'];
 const fields=['Gmina z protokołu','Imię i nazwisko klienta','Model pompy','Instalator / podwykonawca','Odbiór protokołu','Uwagi dla OEM (opcjonalnie)'];
 const inputs=r=>detail.map((k,i)=>'<label>'+fields[i]+'<input autocomplete="off" id="o_'+k+'" maxlength="'+(k==='remarks'?300:90)+'" '+(k==='date'?'type="date" max="'+today()+'"':'')+' value="'+esc(r[k])+'"></label>').join('');
 function values(id="o_"){
  const o={};
  for(const [i,k] of detail.entries()){
   const el=$(id+k);o[k]=el.value.trim().replace(/\s+/g,' ');
   if((!o[k]&&k!=='remarks')||!el.checkValidity()){el.focus();throw Error('Sprawdź pole „'+fields[i]+'”.')}
  }
  return o;
 }
 $('billing').innerHTML=inputs(demo?fake:{date:today()});
 function prepare(hit,id){
  const r={...values(id),ref:hit.ref,city:hit.city,street:hit.street,houseNumber:hit.number,postCode:hit.postcode,stage:'pending'};
  r.address=(hit.street&&clean(hit.street)!==clean(hit.city)?(clean(hit.city)!==clean(r.g)?hit.city+', ':'')+hit.street:hit.city)+' '+hit.number;
  if(!demo&&db[key(r)])throw Error('To zlecenie jest już w rejestrze. Sprawdź jego status przed ponownym dodaniem.');
  return r;
 }
 async function sync(){
  const pending=rows().filter(r=>!['approved','paid'].includes(r.stage));
  if(!pending.length||demo)return;
  const {states,error}=await varmeroAction({action:'completed',pending});
  if(error)return 0;
  for(const r of pending){
   const state=states?.find(x=>x.ref===r.ref);
   if(!state||db[key(r)]!==JSON.stringify(r))continue;
   const stage=['pending','ready'].includes(r.stage)?state.state==='other'?'pending':'ready':r.stage;
   if(stage!==r.stage||r.portal!==state.state)save({...r,stage,portal:state.state});
  }
  return states?.length||0;
 }
 function watch(){
  if(demo)return;
  const slot=Symbol.for('fp.oem.watch');
  clearInterval(window[slot]);
  const check=async()=>{try{await sync();if(!rows().some(r=>['pending','ready','sent'].includes(r.stage)&&r.portal!=='verified'&&r.portal!=='closed'))clearInterval(window[slot])}catch{clearInterval(window[slot])}};
  window[slot]=setInterval(check,3500);check();
 }
 function record(r){save(r);watch()}
 async function excel(){
  if(!window.ExcelJS)await new Promise((ok,fail)=>{
   const s=document.createElement('script');
   s.src=demo?'exceljs.min.js':'https://mcyniak.github.io/varmero/exceljs.min.js';
   s.crossOrigin='anonymous';s.referrerPolicy='no-referrer';
   s.integrity='sha384-0zd7ZtbUS7ZjA7R3ksofNUFdm9vd45Fi4bTZB7lWw6iN+81AM74eloi64zaY3yM2';
   s.onload=()=>{s.remove();ok()};s.onerror=()=>{s.remove();fail(Error('Nie udało się załadować biblioteki Excel. Sprawdź połączenie.'))};document.head.append(s);
  });
  return new window.ExcelJS.Workbook();
 }
 const columns=['L.p.','Gmina','Imię i Nazwisko','Adres','MODEL POMPY','Uwagi'];
 async function workbook(list,blue,internal=false){
  const w=await excel(),s=w.addWorksheet('Arkusz1');
  const head=[...columns];
  if(blue)head[4]='model pompy';
  if(internal)head.push('Instalator','Odbiór protokołu','Zlecenie','Etap','Wysłano','Zgoda OEM','Nr FV');
  s.addRow(head);
  list.forEach((r,i)=>{
   const line=[i+1,r.g,r.name,r.address,r.model,r.remarks||''];
   if(internal)line.push(r.installer,r.date,r.ref,statusText(r),r.sent||'',r.approval||'',r.invoice||'');
   s.addRow(line);
  });
  const widths=blue?[4.140625,9.140625,22.140625,22.140625,14.42578125,31.42578125]:[4.140625,6.7109375,24.42578125,24.42578125,14.7109375,24.42578125];
  widths[1]=Math.max(widths[1],...list.map(r=>Math.min(32,r.g.length+1)));
  s.columns.forEach((c,i)=>c.width=widths[i]||24);
  const edge={style:'thin',color:{indexed:64}};
  s.eachRow((row,i)=>{
   let lines=1;
   row.eachCell({includeEmpty:true},(c,j)=>{
    const main=j>=3&&(i===1||j<=5);
    c.font={name:blue&&main?(i>1&&j===5?'Aptos Narrow':'Arial'):'Calibri',size:blue&&main&&i>1?10:11,bold:i===1&&j>=3};
    c.border={top:edge,left:edge,right:edge,bottom:edge};
    c.alignment={horizontal:'center',vertical:'middle',wrapText:j>1};
    if(blue&&i===1)c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF9DC3E6'}};
    if(i>1)lines=Math.max(lines,Math.ceil(c.text.length/(s.getColumn(j).width*.78)));
   });
   if(lines>1)row.height=Math.min(405,15*(lines+1));
  });
  s.pageSetup={...s.pageSetup,fitToPage:true,fitToWidth:1,fitToHeight:0,orientation:internal?'landscape':'portrait'};
  return new Uint8Array(await w.xlsx.writeBuffer());
 }
 function download(data,name,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
 }
 const b64=bytes=>{
  let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
 };
 const encode=t=>new TextEncoder().encode(t);
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 function draft(to,subject,body,filename,bytes){
  const wrap=b=>b64(b).match(/.{1,76}/g).join('\r\n');
  const tag='fp_'+crypto.randomUUID();
  const header=Array.from(subject).join('').match(/.{1,21}/gu).map(t=>'=?UTF-8?B?'+b64(encode(t))+'?=').join('\r\n ');
  return ['X-Unsent: 1','To: '+to,'Subject: '+header,'MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="'+tag+'"','','--'+tag,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(encode(body.replace(/\n/g,'\r\n'))),'--'+tag,'Content-Type: '+mime,'Content-Disposition: attachment; filename="PC do FV.xlsx";', " filename*=UTF-8''"+encodeURIComponent(filename),'Content-Transfer-Encoding: base64','',wrap(bytes),'--'+tag+'--',''].join('\r\n');
 }
 const dlg=root.querySelector('dialog'),form=root.querySelector('form'),area=$('accounts');
 let group='';
 function message(t){$('feedback').textContent=t;$('feedback').scrollIntoView({block:'nearest'})}
 function button(id,fn){
  $(id).onclick=async e=>{
   e.preventDefault();const el=e.currentTarget;el.disabled=true;
   try{await fn()}catch(err){message(err.message||'Operacja się nie powiodła.')}finally{el.disabled=false}
  };
 }
 function back(){
  $('heading').textContent='Pierwsze uruchomienie';area.hidden=true;area.replaceChildren();form.hidden=false;dlg.scrollTop=0;
 }
 function update(r,change){
  if(db[key(r)]!==JSON.stringify(r))throw Error('Wpis zmienił się. Odśwież rejestr.');
  save({...r,...change});watch();render();
 }
 function edit(r){
  const frozen=['sent','approved','paid'].includes(r.stage);
  area.innerHTML='<button id="listBack">← Rejestr</button><b>'+esc(r.ref+' · '+r.address)+'</b><p>'+esc(statusText(r))+'</p><div class="grid" id="editFields">'+inputs(r).replaceAll('id="o_','id="edit_')+'</div><div id="feedback" role="status"></div>'+
   (frozen?'':'<button id="saveRow">Zapisz dane</button>')+
   (r.stage==='pending'?'<p>Jeśli załączanie anulowano, usuń oczekujący wpis przed ponowną próbą.</p><button id="discard">Usuń oczekujący wpis</button>':'')+
   (included(r)?'<button id="markSent">Potwierdzam wysłanie tego adresu do OEM</button>':'')+
   (r.stage==='sent'?'<button id="fix">OEM prosi o poprawkę</button><label>Data wyraźnej zgody OEM na FV<input type="date" id="approval" max="'+today()+'" min="'+r.sent+'"></label><button id="approve">Zapisz zgodę dla tego adresu</button>':'')+
   (r.stage==='fix'?'<button id="fixed">Potwierdzam poprawkę w portalu i ponowne zakończenie</button>':'')+
   (r.approval?'<p>Zgoda OEM z dnia '+esc(r.approval)+'</p>':'')+
   (r.stage==='approved'?'<label>Numer wystawionej faktury<input id="invoice" maxlength="70"></label><button id="invoiceSave">Zapisz numer FV</button>':'')+
   (r.invoice?'<p>FV '+esc(r.invoice)+'</p>':'');
  dlg.scrollTop=0;button('listBack',render);
  if(frozen)$('editFields').querySelectorAll('input').forEach(n=>n.disabled=true);
  else button('saveRow',()=>{
   const result=values('edit_');group=clean(result.g);update(r,result);
  });
  if($('discard'))button('discard',()=>{if(confirm('Usunąć tylko lokalny wpis oczekujący?')&&db[key(r)]===JSON.stringify(r)){delete db[key(r)];render()}});
  if($('markSent'))button('markSent',()=>update(r,{stage:'sent',sent:today()}));
  if($('fix'))button('fix',()=>update(r,{stage:'fix'}));
  if($('fixed'))button('fixed',()=>update(r,{...values('edit_'),stage:'pending',portal:'other',sent:''}));
  if($('approve'))button('approve',()=>{
   if(['done','other'].includes(r.portal)||!r.portal)throw Error('Brak weryfikacji. Pokaż zlecenie po kontroli OEM i odśwież status.');const el=$('approval');if(!el.value||!el.checkValidity())throw Error('Sprawdź datę zgody OEM.');
   update(r,{stage:'approved',approval:el.value});
  });
  if($('invoiceSave'))button('invoiceSave',()=>{
   const invoice=$('invoice').value.trim();if(!invoice)throw Error('Podaj numer FV.');
   update(r,{stage:'paid',invoice});
  });
 }
 async function history(){
  const result=await varmeroAction({action:'history'});
  if(result.error)throw Error(result.error);
  const items=result.items.filter(r=>!db[key(r)]);
  if(!items.length)throw Error('Pokaż na liście Varmero zakończone pierwsze uruchomienie spoza rejestru i ponów próbę.');
  area.innerHTML='<button id="listBack">← Rejestr</button><b>Uruchomienia zakończone poza skrótem</b><label>Widoczne na liście Varmero<select id="past"><option value="">Wybierz adres</option>'+items.map((r,i)=>'<option value="'+i+'">'+esc([r.ref,r.city,r.street,r.number].join(' '))+'</option>').join('')+'</select></label><div class="grid">'+inputs({}).replaceAll('id="o_','id="past_')+'</div><label>Wysłano już do OEM? Podaj datę wysyłki<input type="date" id="prior" max="'+today()+'"></label><label class="check"><input type="checkbox" id="confirmed">Sprawdziłem protokół i upewniłem się, że adres nie został już zafakturowany.</label><div id="feedback" role="status"></div><button id="pastSave" class="primary">Dodaj do rejestru</button>';
  dlg.scrollTop=0;button('listBack',render);
  $('past').onchange=()=>{for(const k of detail)$('past_'+k).value='';$('confirmed').checked=false;$('prior').value=''};
  button('pastSave',async()=>{
   const hit=items[$('past').value];
   if(!hit||!$('confirmed').checked)throw Error('Wybierz adres i sprawdź dokumenty.');
   const r=prepare(hit,'past_'),sent=$('prior').value;
   if(!$('prior').checkValidity()||sent&&sent<r.date)throw Error('Sprawdź datę wysyłki.');
   const status=await varmeroAction({action:'completed',pending:[r]});
   if(!status.refs?.includes(r.ref)||db[key(r)])throw Error('Wpis już istnieje lub zmieniła się lista. Sprawdź zlecenie.');
   save({...r,portal:status.states[0].state,stage:sent?'sent':'ready',sent});group=clean(r.g);render();
  });
 }
 function render(){
  const all=rows(),groups=new Map(all.map(r=>[clean(r.g),r.g]));
  if(!groups.has(group))group=clean((all.find(included)||all[0])?.g||'');
  const g=groups.get(group)||'',list=all.filter(r=>clean(r.g)===group),ready=list.filter(included);
  const name=g.replace(/[^\p{L}\d .-]/gu,'_')+' PC do FV.xlsx';
  const subject='Varmero – pierwsze uruchomienia – '+g;
  const body='Dzień dobry,\n\nw załączeniu przesyłam zestawienie pierwszych uruchomień pomp ciepła Varmero dla gminy '+g+' (liczba adresów: '+ready.length+'). Protokoły są dostępne w portalu Varmero.\n\nProszę o sprawdzenie zestawienia i wskazanie adresów, na które możemy wystawić fakturę. W razie pytań lub uwag dotyczących uruchomień proszę o bezpośredni kontakt ze mną.\n\nPozdrawiam';
  area.innerHTML='<div class="grid"><button id="goBack">← Protokół</button><button id="refreshRows">Sprawdź statusy</button></div>'+
   '<p>'+(demo?'Próba na fikcyjnych danych.':'Dane tylko w tym profilu Chrome na serwis.varmero.pl. Mogą je odczytać skrypty portalu. Używaj osobnego profilu służbowego. Czyszczenie danych strony usuwa rejestr. Pobieraj kopię wewnętrzną.')+'</p>'+
   '<p>„Zakończone” czeka na kontrolę. „Zakończono” oznacza weryfikację. Zgoda na FV wymaga osobnego potwierdzenia OEM.</p><div id="feedback" role="status"></div>'+
   (demo?'':'<button id="history">Dodaj zakończone zlecenie podwykonawcy</button>')+
   (all.length?'<label>Gmina · liczba nowych do OEM<select id="group">'+[...groups].sort((a,b)=>a[1].localeCompare(b[1],'pl')).map(([v,n])=>'<option value="'+esc(v)+'" '+(v===group?'selected':'')+'>'+esc(n)+' · '+all.filter(r=>clean(r.g)===v&&included(r)).length+'</option>').join('')+'</select></label>':'<b>Nie ma jeszcze protokołów. Zacznij od wyboru PDF.</b>')+
   (ready.length?'<section class="stack"><b>Do weryfikacji OEM · '+ready.length+'</b><p>'+ready.map(r=>esc(r.address)).join(' • ')+'</p>'+
   '<div class="grid"><label>Adres e-mail OEM<input id="to" type="email" placeholder="Wpisz raz" value="'+esc(db[prefix+'to'])+'"></label><label>Format załącznika<select id="style"><option value="blue">Galewice · niebieski</option><option value="white" '+(group==='biała'?'selected':'')+'>Biała · biały</option></select></label></div>'+
   '<details><summary>Podgląd i kopiowanie wiadomości</summary><b>'+esc(subject)+'</b><textarea id="mailText" rows="9" readonly>'+esc(body)+'</textarea><button id="copyMail">Kopiuj treść</button></details>'+
   '<button class="primary" id="eml">Pobierz szkic z Excelem (.eml)</button><button id="xlsx">Pobierz sam Excel</button>'+
   '<p>Otwórz plik w Outlooku i sprawdź załącznik. Jeśli szkic otworzy się tylko do odczytu, skopiuj treść i dodaj pobrany Excel. Po wysyłce oznacz wysłane adresy.</p><button id="sentAll">Oznacz całą tę listę jako wysłaną</button></section>':'')+
   (list.some(r=>r.stage==='pending')?'<p>Brak zakończenia? Pokaż zlecenie na liście Varmero bez filtra otwartych spraw i kliknij skrót ponownie. Wpisy oczekujące nie trafią do OEM.</p>':'')+
   (all.length?'<b>Adresy · kliknij, aby zmienić dane lub zapisać decyzję OEM</b>'+list.map((r,i)=>'<button class="item" id="entry'+i+'">'+esc(r.address)+' · '+esc(r.name)+'<br><small>'+esc(r.ref)+' · '+esc(statusText(r))+'</small></button>').join('')+
   '<button id="internalX">Rejestr wewnętrzny · wszystkie gminy (.xlsx)</button><button id="sheets">Kopiuj odbiory do tabeli Google</button>':'');
  dlg.scrollTop=0;
  button('goBack',back);button('refreshRows',async()=>{const n=await sync();render();message('Liczba dopasowanych widocznych zleceń: '+(n||0)+'. Pozostałe zachowały poprzedni status.')});
  if(!demo)button('history',history);
  if(!all.length)return;
  button('sheets',async()=>{
   if(demo)throw Error('W przykładzie przekazywanie danych jest wyłączone.');
   const rows=list.filter(r=>r.stage!=='pending').map(({address,name,installer,date})=>({address,name,installer,date}));
   if(!rows.length)throw Error('Nie ma zakończonych zgłoszeń. Sprawdź statusy przed skopiowaniem.');
   await navigator.clipboard.writeText(JSON.stringify({version:'vp3',g,rows}));
   message('Skopiowano odbiory ('+rows.length+'). W tabeli gminy wybierz kartę pomp → Varmero → Odbiór protokołów. Wklej Ctrl + V i sprawdź podgląd. Dodatek do tabeli wymaga jednorazowego ustawienia ze strony skrótu.');
  });
  $('group').onchange=e=>{group=e.target.value;render()};
  list.forEach((r,i)=>button('entry'+i,()=>edit(r)));
  button('internalX',async()=>download(await workbook(all,true,true),'Rejestr wewnętrzny '+today()+'.xlsx',mime));
  if(!ready.length)return;
  button('copyMail',async()=>{await navigator.clipboard.writeText(body);message('Skopiowano treść.')});
  function verify(){
   if(ready.some(r=>db[key(r)]!==JSON.stringify(r)))throw Error('Wpisy zmieniły się. Odśwież rejestr.');
  }
  async function generate(mail){
   verify();const to=$('to').value.trim(),blue=$('style').value==='blue';
   if(mail){
    if(!$('to').checkValidity()||!/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(to))throw Error('Podaj adres e-mail OEM.');
    db[prefix+'to']=to;
   }
   const data=await workbook(ready,blue);verify();
   if(mail)download(draft(to,subject,body,name,data),name.replace(/xlsx$/,'eml'),'message/rfc822');
   else download(data,name,mime);
   message('Plik gotowy. Nic nie wysłano.');
  }
  button('eml',()=>generate(true));button('xlsx',()=>generate(false));
  button('sentAll',()=>{
   verify();if(!confirm('Czy wysłano do OEM wszystkie wymienione adresy ('+g+', '+ready.length+')?'))return;
   ready.forEach(r=>save({...r,stage:'sent',sent:today()}));render();
  });
 }
 $('registry').onclick=async()=>{
  try{await sync();render();form.hidden=true;area.hidden=false;$('heading').textContent='Rejestr i rozliczenia';dlg.scrollTop=0}
  catch{alert('Nie udało się otworzyć rejestru. Sprawdź dostęp do pamięci witryny.')}
 };
 watch();
 return {prepare,record};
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
 root.innerHTML='<style>:host{all:initial}*{box-sizing:border-box}dialog{border:none;border-radius:20px;padding:0;width:min(540px,95vw);max-height:94vh;color:#10293d;background:white;font:14px/1.45 "Segoe UI",sans-serif;box-shadow:0 20px 70px #10293d55;color-scheme:light}dialog::backdrop{background:#0b223d88}header,footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px;background:#10293d;color:white}header small{color:#8de1cb;font-weight:600;letter-spacing:1px}h2{font-size:21px;margin:2px 0 0}main{padding:20px 22px;display:grid;gap:14px}input,select,button{font:inherit;color:inherit;min-width:0;padding:9px 10px;border:1px solid #bacbd5;border-radius:8px;background:white}input:focus,select:focus,button:focus-visible{outline:2px solid #007b68}label{display:grid;font-size:13px;font-weight:600;gap:4px}input,select{font-weight:400;width:100%;font-size:14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.check{display:flex;align-items:center;gap:10px;font-weight:500;cursor:pointer}.check input{width:17px;height:17px;flex-shrink:0;accent-color:#007360}button{cursor:pointer;font-weight:600}button:disabled{opacity:.55;cursor:default}#close{background:transparent;border:none;font-size:22px;padding:4px 8px}#pick{text-align:center;background:#edf9f5;color:#056257;padding:14px;border:1.5px dashed #7bbaae;overflow-wrap:anywhere}#next{background:#006c60;border-color:#006c60;color:white;padding:11px 16px}footer{position:sticky;bottom:0;background:#f5f8fa;color:#10293d;border-top:1px solid #e1e9ee}p{margin:0;color:#52667c;font-size:13px}#msg{white-space:pre-line;background:#e6f7ef;color:#075e48;padding:13px;border-radius:10px;overflow-wrap:anywhere}#msg.err{background:#fff1dd;color:#80420f}[hidden]{display:none!important}#file{display:none}.stack{display:grid;gap:12px}@media(max-width:420px){.grid{grid-template-columns:1fr}footer{flex-wrap:wrap}}#audit,#pages,main{min-width:0}#audit details{min-width:0}#pages{overflow:auto;max-height:58vh}#audit summary{cursor:pointer;color:#006c60;font-weight:bold}#accounts{display:grid;gap:12px;padding:20px}#accounts section{background:#edf9f5;padding:14px;border-radius:12px}#accounts textarea{width:100%;font:inherit;margin:10px 0}#accounts summary{cursor:pointer}#feedback,.item small{color:#006c60}.item{text-align:left;overflow-wrap:anywhere}.primary,#registry{background:#006c60;color:white}#accounts button{white-space:normal}</style>'+
 '<dialog aria-labelledby="heading"><header><div><small>'+(demo?'PRZYKŁAD · DANE FIKCYJNE':'PROTOKOŁY · VARMERO')+'</small><h2 id="heading">Pierwsze uruchomienie</h2></div><button id="close" aria-label="Zamknij">×</button></header>'+
 '<div id="accounts" hidden></div><form autocomplete="off"><main><button type="button" id="registry">Rejestr gmin · Excel i e-mail do OEM</button><input id="file" type="file" accept=".pdf,application/pdf"><button type="button" id="pick">Wybierz PDF lub przeciągnij go tutaj</button><p id="tip">Adres możesz wyszukać bez pliku. Sprawdź dane z nazwy PDF. Jeśli adres nie ma ulicy, zostaw to pole puste.</p><button id="testSearch" type="button">Test wyszukiwania bez PDF</button>'+
 '<div class="grid"><label>Miejscowość<input id="city" required maxlength="100"></label><label>Ulica<input id="street" maxlength="120"></label><label>Numer budynku<input id="houseNumber" required maxlength="22"></label><label>Kod pocztowy<input id="postCode" placeholder="Opcjonalnie" pattern="[0-9]{2}-[0-9]{3}"></label></div>'+
 '<div id="audit" class="stack" hidden></div><div id="msg" role="status" hidden></div><div class="stack" id="details" hidden><b>Dane do rozliczenia</b><div class="grid" id="billing"></div><p>Sprawdź gminę z nazwy PDF. Dane pozostaną w tym profilu Chrome w pamięci Varmero. Instalator i data są tylko dla firmy.</p><label>Pompa podłączona do sieci<select id="net"><option value="">Wybierz odpowiedź</option><option value="yes">Tak</option><option value="no">Nie</option></select></label><label id="offline" class="check" hidden><input type="checkbox" id="offlineOk">Brak połączenia wpisano w protokole.</label><div class="grid"><label>Notatka<input id="notes"></label><label>Notatka wewnętrzna<input id="internal"></label></div><label class="check"><input type="checkbox" id="ok">Sprawdziłem adres, podpisy i kompletność protokołu.</label></div>'+
 '<p id="safe">Samo wyszukanie adresu nie dołącza pliku. Zgody i końcowe zatwierdzenie pozostają po Twojej stronie.</p></main><footer><button type="button" id="cancel">Anuluj</button><button type="submit" id="next">Wyszukaj zlecenie</button></footer></form></dialog>';
 const $=id=>root.getElementById(id),dialog=root.querySelector('dialog'),form=root.querySelector('form');
 const keys=['city','street','houseNumber','postCode'],val=k=>$(k).value.trim();
 let file=null,hit=null,busy=false,done=false,entry;
 const audit=scanControl(root);let registry;
 try{registry=registerOEM(demo,root)}catch{host.remove();alert('Sprawdź dostęp do pamięci witryny. Rejestr jest niedostępny.');return}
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
  reset();audit.reset();file=null;
  $('pick').textContent='Wybierz PDF lub przeciągnij go tutaj';
  const f=files[0];
  if(!f||files.length!==1||!f.name.toLowerCase().endsWith('.pdf')||f.size>30*1024*1024)return say('Wybierz jeden dokument PDF do 30 MB.',true);
  busy=true;$('next').disabled=$('registry').disabled=true;
  try{
   if(await f.slice(0,5).text()!=='%PDF-')return say('Ten plik nie jest dokumentem PDF.',true);
   file=f;$('pick').textContent=f.name+' · Zmień plik';
   keys.forEach(k=>$(k).value='');
   const [line,town]=f.name.replace(/\.pdf$/i,'').replace(/_/g,' ').split(/\s+gm(?:ina)?\.?\s*/i);
   for(const k of ['name','model','installer','remarks'])$('o_'+k).value='';
   $('o_g').value=town?.trim()||'';
   const [address,city]=line.split(',').map(x=>x.trim());
   const m=address.match(/^(.+?)\s+(\d+\s*[a-zA-Z]?(?:[\/-]\d+[a-zA-Z]?)?)$/);
   if(m){
    const street=m[1].replace(/^ul\.?\s+/i,'').trim(),place=city||town?.trim();
    const isStreet=!!place||/^ul\.?\s/i.test(m[1]);
    $('city').value=place||(isStreet?'':street);
    $('street').value=isStreet&&street.toLowerCase()!==place?.toLowerCase()?street:'';
    $('houseNumber').value=m[2].replace(/\s/g,'');
   }
   await audit.inspect(f);$('audit').scrollIntoView({block:'nearest'});
  }catch{say('Nie udało się odczytać dokumentu. Wybierz go ponownie.',true)}
  finally{busy=false;$('next').disabled=$('registry').disabled=false}
 }
 $('pick').onclick=()=>$('file').click();
 $('file').onchange=e=>pick(e.target.files);
 dialog.ondragover=e=>e.preventDefault();
 dialog.ondrop=e=>{e.preventDefault();if(!form.hidden)pick(e.dataTransfer.files)};
 $('net').onchange=()=>{
  const offline=val('net')==='no';$('offline').hidden=!offline;$('offlineOk').checked=false;
  for(const k of ['notes','internal'])if(['','brak uwag'].includes(val(k)))$(k).value=val('net')?'brak uwag':'';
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
   if(!demo&&!audit.ready()){say('Sprawdź skan i wszystkie sekcje wzoru. Dołączanie PDF zablokowane.',true);$('audit').scrollIntoView({block:'start'});return}
   try{entry=registry.prepare(hit)}catch(e){return say(e.message,true)}
   if(!val('net')||!val('notes')||!val('internal')||!$('ok').checked)return say('Sprawdź podłączenie do sieci, obie notatki oraz kompletność dokumentu.',true);
   if(val('net')==='no'&&!$('offlineOk').checked)return say('Brak sieci musi być wpisany w dodatkowych uwagach na skanie protokołu.',true);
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
    else{host.remove();file=null;if(r.begin)alert('Po sprawdzeniu adresu rozpocznij pracę w Varmero, zamknij szczegóły i ponownie uruchom skrót. PDF nie został dołączony.');else if(r.prepared){try{registry.record(entry);alert('PDF dołączony. Sprawdź dokument, notatki i zgody. Po zakończeniu pokaż zlecenie na liście i otwórz Rejestr gmin w skrócie.')}catch{alert('PDF w formularzu, ale zabrakło miejsca na wpis w rejestrze. Zapisz dane osobno.')}}}
   }
  }catch{if(host.isConnected&&!dialog.open)dialog.showModal();reset();say('Sprawdź formularz w Varmero przed ponowną próbą.',true)}
  finally{busy=false;controls.forEach(n=>n.disabled=false)}
 };
 dialog.showModal();
}

panelVarmero(false)})();

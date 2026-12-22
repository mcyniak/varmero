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

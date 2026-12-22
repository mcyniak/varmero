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

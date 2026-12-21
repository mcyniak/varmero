'use strict';
const $=s=>document.getElementById(s);
const paths={logo:'M3 6l5 8L14 3M5 20h6L21 3M16 20l5-8',disk:'M4 5c0-4 16-4 16 0s-16 4-16 0v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0',info:'M12 11v5m0-9v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',up:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',down:'M12 3v13m-5-5 5 5 5-5M4 15v6h16v-6',file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',plus:'M12 4v16M4 12h16',search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',clock:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',check:'M5 12l5 5L20 6',go:'M9 6l6 6-6 6',x:'M6 6l12 12M6 18 18 6',send:'M21 3 3 10l8 3 3 8zM11 13 21 3'};
function icon(k){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(n=>n.insertAdjacentHTML('afterbegin',icon(n.dataset.icon)));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const norm=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const key=r=>norm(r.g)+'|'+norm(r.a);
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const pl=d=>d?d.split('-').reverse().join('.'):'—';
const statuses=['Wszystkie statusy','Brak protokołu','Do Varmero','Weryfikacja OEM','Do faktury','Zafakturowano','Do poprawy','Sprawdź protokół'];
const titles=['Wszystkie','Do sprawdzenia','Do Varmero','Weryfikacja OEM','Do faktury'];
const group=s=>[1,6,7].includes(s)?1:s;
const ready=r=>r.pdf&&r.inst&&r.date&&r.ok&&(r.net==='tak'||r.net==='nie'&&r.note);
function stage(r){if(r.returned)return 6;if(!r.pdf)return 1;if(!ready(r))return 7;if(!r.sent)return 2;if(!r.oem)return 3;return r.fv?5:4}
const options=(list,v)=>list.map(([val,name])=>'<option value="'+esc(val)+'" '+(String(val)===String(v)?'selected':'')+'>'+esc(name)+'</option>').join('');
const modal=$('modal');let db,data=[],real=[],demo=false,category=0,timer;
function message(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,5500)}
function fail(e){const t=e.message||String(e);if(modal.open&&$('err'))$('err').textContent=t;else message(t)}
function show(title,body,btn,run){
 modal.innerHTML='<form id="form"><div class="head row"><h2>'+esc(title)+'</h2><button class="plain" type="button" aria-label="Zamknij" id="close">'+icon('x')+'</button></div><div class="body">'+body+'</div><div class="bottom actions"><span class="error" role="alert" id="err"></span><button type="button" id="cancel">'+(btn?'Anuluj':'Zamknij')+'</button>'+(btn?'<button class="primary" id="save">'+btn+'</button>':'')+'</div></form>';
 $('close').onclick=$('cancel').onclick=()=>modal.close();
 $('form').onsubmit=async e=>{e.preventDefault();if(!run)return;let b=$('save');b.disabled=true;try{await run()}catch(e){fail(e)}finally{b.disabled=false}};
 if(!modal.open)modal.showModal();modal.scrollTop=0;
}
function init(){window.addEventListener('beforeunload',event=>{if(real.length){event.preventDefault();event.returnValue=true}})}
async function commit(items,info){
 const updates=new Map(items.map(r=>[r.id,r]));data=[...items,...data.filter(r=>!updates.has(r.id))];if(!demo)real=data;
 modal.close();reset();message(info);
}
function base(){let f=norm($('q').value);return data.filter(r=>(!$('town').value||r.g===$('town').value)&&norm([r.a,r.g,r.name,r.inst,r.model,r.fv].join(' ')).includes(f))}
function visible(){return base().filter(r=>(!category||group(stage(r))===category)&&(!$('phase').value||stage(r)===+$('phase').value))}
function draw(){
 const t=$('town').value;$('town').innerHTML=options([['','Wszystkie gminy'],...[...new Set(data.map(r=>r.g))].sort((a,b)=>a.localeCompare(b,'pl')).map(x=>[x,x])],t);
 const list=base(),v=visible();
 $('chips').innerHTML=titles.map((s,i)=>'<button class="card '+(category===i&&!$('phase').value?'active':'')+'" data-cat="'+i+'"><span class="row">'+s+'<span class="ico c'+i+'">'+icon(['grid','file','send','clock','check'][i])+'</span></span><strong>'+(i?list.filter(r=>group(stage(r))===i).length:list.length)+'</strong></button>').join('');
 $('rows').innerHTML=v.map(r=>{let s=stage(r);return '<tr data-id="'+r.id+'"><td><b>'+esc(r.a)+'</b><small>'+esc(r.g)+'</small></td><td>'+esc(r.model||'—')+'</td><td>'+esc(r.inst||'—')+'</td><td>'+pl(r.date)+'</td><td><span class="badge c'+(s===7?1:s)+'">'+statuses[s]+'</span></td><td><button class="plain" aria-label="Otwórz '+esc(r.a)+'">'+icon('go')+'</button></td></tr>'}).join('');
 $('count').textContent='Widoczne instalacje · '+v.length+' z '+data.length;
 $('empty').hidden=!!v.length;$('empty').innerHTML=data.length?'<h3>Brak wyników dla tych filtrów</h3>':'<div class="ico c4">'+icon('file')+'</div><h3>Zacznij od listy instalacji</h3><p>Wczytaj zestawienie XLSX gminy lub dodaj pierwszy adres ręcznie. Możesz też sprawdzić cały proces na przykładach.</p><button id="try">Wypróbuj demo '+icon('go')+'</button>';if($('try'))$('try').onclick=toggle;
 $('demo').hidden=demo;$('banner').hidden=!demo;
}
function reset(){category=0;$('q').value=$('town').value=$('phase').value='';draw()}
$('phase').innerHTML=options(statuses.map((s,i)=>[i||'',s]),'');
$('chips').onclick=e=>{let b=e.target.closest('button');if(b){category=+b.dataset.cat;$('phase').value='';draw()}};
$('rows').onclick=e=>{let tr=e.target.closest('tr');if(tr)edit(data.find(r=>r.id===tr.dataset.id))};
$('town').onchange=$('q').oninput=draw;$('phase').onchange=()=>{category=0;draw()};$('reset').onclick=reset;
function field(k,title,v='',attr=''){return '<label>'+title+'<input id="'+k+'" value="'+esc(v)+'" '+attr+'></label>'}
function tick(k,title,v){return '<label class="check"><input type="checkbox" id="'+k+'" '+(v?'checked':'')+'>'+title+'</label>'}
function val(k){return $(k).value.trim()}
function check(k){return $(k).checked}
function dateField(k,title,v){return field(k,title,v,'type="date" max="'+today()+'"')}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(demo?'DEMO_':'')+name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
function filename(r){return (r.a+' gm. '+r.g).replace(/[\\/:*?"<>|]/g,'_')+'.pdf'}
async function pdfValid(file){if(!file||file.size>30*1024*1024||!(await file.slice(0,5).text()).startsWith('%PDF-'))throw Error('Wybierz prawidłowy PDF do 30 MB.')}
async function copy(txt,el){try{await navigator.clipboard.writeText(txt);el.textContent='Skopiowano'}catch{let ta=document.createElement('textarea');ta.value=txt;el.after(ta);ta.select()}}
function edit(r={}){
 show(r.id?'Karta instalacji':'Dodaj instalację',
 '<div class="grid">'+field('g','Gmina *',r.g,'required list="gminy"')+field('a','Adres *',r.a,'required')+'<label>Imię i nazwisko<textarea id="name" rows="2">'+esc(r.name)+'</textarea></label>'+field('model','Model pompy',r.model,'list="models"')+'</div>'+
 '<datalist id="gminy"></datalist><datalist id="models">'+options(['VPM9008','VPM9012','VPM9020'].map(x=>[x,x]))+'</datalist>'+
 '<label>Uwagi do zestawienia OEM<textarea id="remarks" rows="2">'+esc(r.remarks)+'</textarea></label>'+
 '<section class="box"><h3>1. Odbiór protokołu</h3><div class="grid">'+field('inst','Instalator',r.inst,'list="team"')+dateField('date','Data odbioru',r.date)+'</div><datalist id="team"></datalist>'+
 (r.pdf?'<div class="row"><small>'+esc(r.pdf.name)+'</small><button type="button" id="getpdf">Pobierz PDF do Varmero</button></div>':'')+
 '<label>'+(r.pdf?'Zastąp skan':'Skan protokołu')+'<input type="file" id="pdf" accept=".pdf"></label><label>Pompa podłączona do sieci<select id="net">'+options([['','Do sprawdzenia'],['tak','Tak'],['nie','Nie']],r.net)+'</select></label><div id="offline" class="alert">'+tick('note','Brak połączenia wpisano w uwagach na protokole',r.note)+'</div>'+tick('ok','Sprawdzono adres, kompletność i podpisy na skanie',r.ok)+'</section>'+
 '<section class="box"><h3>2. Zgłoszenie w Varmero</h3><p>Znajdź właściwy adres ze statusem „przypisane” lub „w trakcie”. W zakładce „Ogólne” uzupełnij obie notatki zgodnie ze stanem faktycznym, dołącz PDF i potwierdź uruchomienie w portalu.</p><div class="actions"><button type="button" id="addr">Kopiuj adres</button><button type="button" id="notatka">Kopiuj „brak uwag”</button>'+(demo?'':'<a class="btn" target="_blank" rel="noopener noreferrer" href="https://serwis.varmero.pl/">Otwórz Varmero ↗</a>')+'</div>'+tick('sent','Potwierdzam zakończenie zgłoszenia w Varmero',r.sent)+'</section>'+
 '<section class="box"><h3>3. Decyzja OEM i rozliczenie</h3>'+tick('returned','Zwrócono do poprawy',r.returned)+'<div class="grid">'+dateField('oem','Data zgody OEM na FV',r.oem)+field('fv','Numer wystawionej FV',r.fv)+'</div><small>Datę uzupełnij dopiero po potwierdzeniu przez OEM tego adresu. Numer faktury zamyka sprawę w rejestrze.</small></section>',
 'Zapisz',async()=>{
 const file=$('pdf').files[0];if(file)await pdfValid(file);
 const n={id:r.id||crypto.randomUUID(),g:val('g'),a:val('a'),name:val('name'),model:val('model'),remarks:val('remarks'),inst:val('inst'),date:val('date'),pdf:file||r.pdf,net:val('net'),note:val('net')==='nie'&&check('note'),ok:check('ok'),sent:check('sent'),returned:check('returned'),oem:val('oem'),fv:val('fv')};
 if(!n.g||!n.a)throw Error('Uzupełnij gminę i adres.');
 if(data.some(x=>x.id!==n.id&&key(x)===key(n)))throw Error('Ten adres już jest w rejestrze gminy. Sprawdź wpis.');
 if(n.date&&!n.pdf)throw Error('Do daty odbioru dodaj skan PDF.');
 if(n.sent&&!ready(n))throw Error('Sprawdź skan, instalatora, datę, sieć i uwagi przed potwierdzeniem zgłoszenia.');
 if(n.returned&&(n.oem||n.fv||n.sent))throw Error('Przy zwrocie usuń potwierdzenie zgłoszenia i dane rozliczenia.');
 if(n.oem&&(!n.sent||n.oem<n.date))throw Error('Zgoda OEM wymaga zakończenia w portalu i daty nie wcześniejszej niż odbiór.');
 if(n.fv&&!n.oem)throw Error('Brakuje daty zgody OEM na fakturowanie.');
 if(r.fv&&(n.fv!==r.fv||n.oem!==r.oem||key(r)!==key(n))&&!confirm('Zmieniasz zafakturowaną pozycję. Zapisać korektę?'))return;
 await commit([n],'Zapisano · '+statuses[stage(n)]);
 });
 $('net').onchange=()=>{$('offline').hidden=val('net')!=='nie';$('notatka').disabled=val('net')!=='tak'||!!val('remarks')};$('net').onchange();$('remarks').oninput=$('net').onchange;
 $('addr').onclick=e=>copy(val('a'),e.currentTarget);$('notatka').onclick=e=>copy('brak uwag',e.currentTarget);
 if(r.pdf)$('getpdf').onclick=()=>download(r.pdf,filename(r));
 $('pdf').onchange=()=>{if($('pdf').files.length){$('ok').checked=$('sent').checked=$('note').checked=false;if(!val('date'))$('date').value=today()}};
}
$('add').onclick=()=>edit();
function toggle(){
 demo=!demo;
 if(!demo){data=real;reset();return}
 data=['Lipowa 12','Polna 8','Słoneczna 24','Łąkowa 7','Leśna 16','Wiosenna 4','Ogrodowa 2'].map((a,i)=>{
 let r={id:crypto.randomUUID(),a,g:i%2?'Przykład II':'Przykład',model:['VPM9012','VPM9008','VPM9020'][i%3],inst:'Instalator '+(i%3+1),name:'Przykład '+(i+1)};
 if(i){r.pdf=new File([samplePDF()],filename(r),{type:'application/pdf'});r.date=today();r.ok=i!==5;r.net=i===5?'nie':'tak';r.sent=i===2||i===3||i===6;r.returned=i===4;r.oem=i===3||i===6?today():'';r.fv=i===6?'DEMO/01':''}
 return r
 });reset()
}
function samplePDF(){
 let s='%PDF-1.4\n',offsets=[],content='BT /F1 24 Tf 55 720 Td (DEMO - fikcyjny dokument testowy) Tj ET';
 ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'].forEach((o,i)=>{offsets.push(s.length);s+=i+1+' 0 obj\n'+o+'\nendobj\n'});
 return s+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+s.length+'\n%%EOF'
}
$('demo').onclick=$('exit').onclick=toggle;
function fold(s){return norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ł','l').replace(/[^a-z0-9]/g,'')}
const columns=['L.p.','Gmina','Imię i Nazwisko','Adres','Model pompy','Uwagi'];
function importExcel(){
 let records=[];
 show('Import z Excela','<p>Wybierz zaufane pliki XLSX z listą instalacji. Pierwszy arkusz każdego pliku musi zawierać nagłówki Gmina i Adres w pierwszym wierszu.</p><input type="file" id="books" multiple accept=".xlsx"><div id="preview"></div><small>Import dodaje nowe adresy. Nie zmienia istniejących pozycji ani nie potwierdza zgody OEM. Dane o rozliczeniach i skany uzupełnij osobno.</small>','Dodaj do rejestru',async()=>{if(records.length)await commit(records,'Dodano instalacje · '+records.length)});
 $('save').disabled=true;
 $('books').onchange=async()=>{
 $('err').textContent='';$('preview').textContent='Sprawdzam arkusze…';$('books').disabled=$('save').disabled=true;records=[];
 const taken=new Set(data.map(key)),seen=new Map(),skip=[];
 try{
 for(const file of $('books').files){
 if(file.size>5*1024*1024)throw Error('Maksymalny rozmiar arkusza to 5 MB.');
 let book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer());let sheet=book.worksheets[0];
 if(!sheet||sheet.rowCount>10000||sheet.columnCount>150)throw Error('Sprawdź zakres pierwszego arkusza. Limit to 10 000 wierszy i 150 kolumn.');
 const headers={};sheet.getRow(1).eachCell((c,i)=>headers[fold(c.text)]=i);
 if(!headers.gmina||!headers.adres)throw Error('Brak kolumn Gmina lub Adres w pliku '+file.name);
 sheet.eachRow((row,i)=>{
 if(i===1)return;
 const cell=k=>headers[k]?row.getCell(headers[k]).text.trim():'';
 const r={id:crypto.randomUUID(),g:cell('gmina').replace(/\s+/g,' '),a:cell('adres').replace(/\s+/g,' '),name:cell('imieinazwisko')||cell('imienazwisko'),model:cell('modelpompy').replace(/\s+/g,' '),remarks:cell('uwagi'),inst:cell('instalator')};
 let id=key(r),ref=file.name+' · wiersz '+i;
 if(!r.g||!r.a){skip.push(ref+' — niepełny adres');return}
 if(taken.has(id)){skip.push(ref+' — już w rejestrze');return}
 if(seen.has(id)){if(seen.get(id))skip.push(seen.get(id).ref+' — powtórzony adres');seen.set(id,null);skip.push(ref+' — powtórzony adres');return}
 seen.set(id,{r,ref});
 });
 }
 records=[...seen.values()].filter(Boolean).map(x=>x.r);
 $('preview').innerHTML='<b>Nowe instalacje · '+records.length+' &nbsp; Pominięte · '+skip.length+'</b><p>'+esc([...new Set(records.map(r=>r.g))].join(', '))+'</p>'+details(skip);
 $('save').disabled=!records.length;
 }catch(e){$('preview').textContent='Nie wczytano zestawienia.';fail(e)}finally{$('books').disabled=false}
 };
}
function details(skip){return skip.length?'<details><summary>Pokaż pominięte pozycje</summary>'+skip.map(s=>'<p>'+esc(s)+'</p>').join('')+'</details>':''}
$('imp').onclick=importExcel;
function scans(){
 let matches=[];
 show('Przypisz skany PDF','<p>Najpierw dodaj instalacje. Nazwij każdy plik według wzoru <b>Adres gm. Gmina.pdf</b>, np. Lipowa 12 gm. Przykład.pdf. Wybierz dokumenty od jednego instalatora.</p><div class="grid">'+field('worker','Instalator','','required')+dateField('day','Data odbioru',today())+'</div><input id="files" type="file" multiple accept=".pdf"><div id="review"></div><small>Sprawdź przypisania przed zapisem. Dopasowanie opiera się na nazwach plików. Treść skanu sprawdza człowiek.</small>','Zapisz dopasowania',async()=>{
 if(!matches.length||!val('worker')||!val('day'))throw Error('Uzupełnij instalatora i datę.');
 await commit(matches.map(([r,pdf])=>({...r,pdf,inst:val('worker'),date:val('day'),ok:false,sent:false,note:false})),'Przypisano skany · '+matches.length);
 });
 $('save').disabled=true;
 $('files').onchange=async()=>{
 const skipped=[],bucket=new Map();matches=[];$('files').disabled=$('save').disabled=true;
 try{
 for(const f of $('files').files){
 try{await pdfValid(f)}catch{skipped.push(f.name+' — niepoprawny PDF lub ponad 30 MB');continue}
 const rows=data.filter(r=>norm(filename(r)).replace(/gm\.\s*/g,'gm.')===norm(f.name).replace(/gm\.\s*/g,'gm.'));
 if(rows.length!==1||rows[0].pdf){skipped.push(f.name+' — brak jednoznacznego adresu lub już przypisano skan');continue}
 const r=rows[0];if(!bucket.has(r))bucket.set(r,[]);bucket.get(r).push(f);
 }
 for(const [r,files] of bucket){if(files.length===1)matches.push([r,files[0]]);else skipped.push(r.a+' — kilka skanów dla tego adresu')}
 $('review').innerHTML='<b>Dopasowano · '+matches.length+' &nbsp; Pominięto (plików) · '+($('files').files.length-matches.length)+'</b>'+matches.map(([r,f])=>'<p>'+esc(f.name)+' → '+esc(r.a+', '+r.g)+'</p>').join('')+details(skipped);$('save').disabled=!matches.length;
 }finally{$('files').disabled=false}
 };
}
$('batch').onclick=scans;
async function exportBook(rows,mode){
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(demo?'DEMO':'Uruchomienia');
 const extra=mode==='oem'?[]:['Instalator','Data odbioru','Status','Zgoda OEM','Nr FV','Sieć','Uwaga o braku sieci','Plik PDF'];
 sheet.addRow([...columns,...extra]);
 rows.forEach((r,i)=>{
 const values=[i+1,r.g,r.name||'',r.a,r.model||'',r.remarks||''];
 if(extra.length)values.push(r.inst||'',r.date||'',statuses[stage(r)],r.oem||'',r.fv||'',r.net||'',r.note?'tak':'',r.pdf?.name||'');
 sheet.addRow(values)
 });
 sheet.columns.forEach((c,i)=>{c.width=[8,20,30,36,19,36,25,18,24,17,18,12,25,48][i];c.alignment={vertical:'middle',wrapText:true}});
 sheet.eachRow((r,i)=>{r.height=i===1?32:44;r.eachCell(c=>{c.font={name:'Calibri',size:11,bold:i===1,color:{argb:i===1?'FFFFFFFF':'FF162B40'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:i===1?'FF11665F':i%2?'FFEDF5F5':'FFFFFFFF'}}})});
 sheet.views=[{state:'frozen',ySplit:1}];sheet.autoFilter={from:'A1',to:{row:1,column:6+extra.length}};
 download(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),({oem:'Do_weryfikacji_OEM',fv:'Do_faktury',all:'Rejestr'})[mode]+'_'+today()+'.xlsx');
}
function report(){
 show('Zestawienia i wiadomość','<div class="grid"><label>Zakres<select id="scope">'+options([['','Wszystkie gminy'],...[...new Set(data.map(r=>r.g))].sort().map(g=>[g,g])],$('town').value)+'</select></label><label>Rodzaj zestawienia<select id="mode">'+options([['oem','Do weryfikacji OEM'],['fv','Do faktury'],['all','Rejestr wewnętrzny']],'oem')+'</select></label></div><div class="box" id="summary"></div><div id="draft" class="box"><h3>Propozycja maila do OEM</h3><textarea rows="7" id="mail"></textarea><button type="button" id="copy">Kopiuj wiadomość</button><small>Dołącz pobrany arkusz w poczcie. Strona niczego nie wysyła.</small></div><small>Eksport uwzględnia gminę i rodzaj wybrane tutaj, niezależnie od filtrów rejestru. Plik XLSX nie zawiera skanów.</small>','Pobierz XLSX',async()=>{if(list.length)await exportBook(list,val('mode'))});
 let list=[];
 function update(){
 let mode=val('mode'),town=val('scope');
 list=data.filter(r=>(!town||r.g===town)&&(mode==='all'||stage(r)===(mode==='fv'?4:3))).sort((a,b)=>key(a).localeCompare(key(b),'pl'));
 $('save').disabled=!list.length;$('draft').hidden=mode!=='oem'||!list.length;
 $('summary').innerHTML='<h3>Liczba instalacji · '+list.length+'</h3><p>'+({all:'Pełna lista z instalatorami, datami i statusem. Do użytku wewnętrznego.',oem:'Tylko zgłoszenia zakończone w Varmero, oczekujące na zgodę OEM. Przed wysłaniem sprawdź nazwiska, modele i uwagi.',fv:'Tylko adresy z odnotowaną zgodą OEM, bez numeru faktury. Zestawienie wewnętrzne.'})[mode]+'</p>'+list.map(r=>'<small>'+esc(r.g+' · '+r.a)+'</small>').join('');
 $('mail').value='Dzień dobry,\n\nprzesyłam zestawienie pierwszych uruchomień pomp Varmero ('+[...new Set(list.map(r=>r.g))].join(', ')+'). Liczba zgłoszeń wynosi '+list.length+'. Proszę o potwierdzenie, które adresy możemy uwzględnić na fakturze, oraz wskazanie ewentualnych poprawek.\n\nPozdrawiam';$('copy').textContent='Kopiuj wiadomość'
 }
 $('copy').onclick=e=>copy(val('mail'),e.currentTarget);$('scope').onchange=$('mode').onchange=update;update()
}
$('report').onclick=report;
$('help').onclick=()=>show('Jak korzystać z rejestru','<ol><li><b>Wczytaj listę.</b> Użyj plików XLSX z nagłówkami '+columns.join(', ')+'. Możesz też zacząć od pojedynczego adresu. W rejestrze jest jedna instalacja na adres w gminie.</li><li><b>Dodaj PDF.</b> Podaj nazwisko instalatora i datę odbioru. Przy wielu plikach użyj „Dodaj skany”. Sprawdź każdy dokument oraz informację o sieci.</li><li><b>Wpisz do portalu.</b> Otwórz kartę adresu, pobierz właściwie nazwany dokument. Użyj zakładki „Protokoły Varmero” w portalu i wybierz pobrany plik. Po zatwierdzeniu zgłoszenia w portalu zaznacz jego zakończenie w rejestrze.</li><li><b>Przygotuj zestawienie.</b> Wybierz gminę i „Do weryfikacji OEM”. Skopiuj treść maila i dołącz plik. Po odpowiedzi wpisz datę zgody dla zaakceptowanych adresów albo zaznacz zwrot do poprawy.</li><li><b>Rozlicz.</b> Pobierz listę „Do faktury”. Wpisanie numeru FV wykluczy adres z kolejnego zestawienia do faktury.</li></ol><div class="alert">Dane pozostają w pamięci tej karty do jej zamknięcia lub odświeżenia. Pracuj w jednej karcie, zachowaj oryginały w firmowym archiwum. Eksport XLSX jest raportem, nie pełną kopią bazy. Przed użyciem danych klientów uzgodnij miejsce przechowywania z firmą.</div>');
draw();init();

import {decodeRows,selectShards,search,statusLabels,litres,normal,csv,classificationsDiffer,locationLabels,orderSources,annualSeries} from './model.mjs';
const $=id=>document.getElementById(id), pretty=n=>new Intl.NumberFormat('en-CA').format(n);
const params=new URLSearchParams(location.search), pageSize=15;
const opt=(v,t)=>new Option(t,v);
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
let index,config,edition,catalogue,cache=new Map(),serial=0,found=[],original=[],applied,page=0,selected=0,pinned=null;
const UNKNOWN='Municipality unassigned';
async function json(path) {
  const r=await fetch(path,{credentials:'omit'});
  if(!r.ok)throw Error('The saved data request failed ('+r.status+').');
  if(!path.endsWith('.gz'))return r.json();
  const blob=await r.blob(),prefix=new Uint8Array(await blob.slice(0,2).arrayBuffer());
  if(prefix[0]!==31||prefix[1]!==139)return JSON.parse(await blob.text());
  if(!window.DecompressionStream)throw Error('This browser cannot unpack the saved records. The worked guide below includes the results in HTML.');
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
function addParagraph(parent,text){parent.append(el('p',text));}
function sourceFiles() {
  const list=$('source-links');list.replaceChildren();
  for(const s of edition.sources){const li=el('li'),a=el('a',s.file);a.href=s.url;li.append(a,' · '+pretty(s.count)+' source rows');list.append(li);}
  $('dates').textContent='Edition captured '+edition.capturedAt.replace('T',' ').replace('Z',' UTC')+'. Most recent successful source check '+index.checkedAt.replace('T',' ').replace('Z',' UTC')+'.';
}
function totals(result) {
  const pair=el('div',undefined,'pair'),p=result.permit,r=result.report;
  for(const [label,value] of [['Maximum permitted per day',p?litres(p.limit)+(typeof p.limit==='number'?' L/day':''):'No matched permit limit'],
    ['Reported at this source in '+applied.year,r?litres(r.amount)+(typeof r.amount==='number'?' L/year':''):'No matched report']]){
    const field=el('p',label);field.append(el('strong',value));pair.append(field);
  }
  return pair;
}
function classification(row) {
  return [row.category,row.purpose,row.water].map(s=>s||'Unreported').join(' · ');
}
function locationNote(r){
  return r && ['different','unavailable'].includes(r.locationCheck)?locationLabels[r.locationCheck]:'';
}
function showDifferences(panel,{permit:p,report:r}) {
  if(locationNote(r))addParagraph(panel,r.locationCheck==='different'
    ?'The published coordinates differ. Rounding, a correction or a different location could explain this. Check both workbooks before relying on the location.'
    :'The two files do not provide enough coordinates to compare locations.');
  if(!classificationsDiffer(p,r))return;
  panel.append(el('strong','The source matches, but the two files classify it differently.'));
  addParagraph(panel,'Permit register · '+classification(p));
  addParagraph(panel,r.year+' annual report · '+classification(r));
}
function annualChart(panel, sources) {
  if (!sources.some(s=>s.permit && s.history.length)) return;
  const {rows,maximum}=annualSeries(sources,catalogue.years);
  const chart=el('section',undefined,'annual-chart');
  chart.append(el('h4','Reported withdrawals · L/year'));
  for(const [i,item] of sources.entries()){
    const row=item.row;
    const key=el('p',undefined,'legend series-'+i);
    key.append(el('strong',i?'B':'A'),(row.source||'Unnamed source')+' · '+row.number+' / '+row.sid);
    chart.append(key);
  }
  for(const {year,reports} of rows){
    const line=el('div',undefined,'year-row');
    const file=edition.sources.find(s=>s.year===year);
    const label=el(file?'a':'span',year);
    if(file){
      label.href=file.url;
      label.title=file.file;
      label.setAttribute('aria-label',year+' Ontario annual water taking workbook (XLSX)');
    }
    line.append(label);
    const group=el('div');
    for(const [i,r] of reports.entries()){
      const value=el('div',undefined,'quantity series-'+i);
      const amount=r?.amount;
      const text=Number.isFinite(amount)?litres(amount)+' L':r?litres(amount):'No match';
      const track=el('span',undefined,'track');
      const mark=el('span');
      if(maximum>0 && Number.isFinite(amount)) mark.style.width=(100*amount/maximum)+'%';
      track.append(mark);
      value.append(el('b',i?'B':'A'),track,el('span',text));
      group.append(value);
    }
    line.append(group);
    chart.append(line);
  }
  chart.append(el('p','Full-year matches on one scale, starting at zero. Select a year for its Ontario workbook (XLSX). Only published years in this edition are shown.','hint'));
  panel.append(chart);
}

function choose(index,focus) {
  if (index<0 || index>=found.length) return;
  selected=index;
  page=Math.floor(index/pageSize);
  table();
  detail();
  if (focus) {
    const target=$(focus);
    (target.disabled?$('detail'):target).focus({preventScroll:true});
  }
  $('detail').scrollIntoView({block:'start'});
}

function sourceNav(panel) {
  const nav=el('div',undefined,'stepper');
  for(const [id,caption,offset] of [['back','← Previous source',-1],['forward','Next source →',1]]){
    const button=el('button',caption);
    button.type='button';
    button.id=id;
    button.disabled=selected+offset<0 || selected+offset>=found.length;
    button.onclick=()=>choose(selected+offset,id);
    nav.append(button);
    if(offset<0) nav.append(el('span',pretty(selected+1)+' / '+pretty(found.length)));
  }
  panel.append(nav);
}

function detail() {
  const panel=$('detail');panel.replaceChildren();
  const current=found[selected];
  if(!current){addParagraph(panel,'Select a matching source to compare its quantities.');return;}
  const {row,permit:p,report:r,status,history}=current;
  sourceNav(panel);
  const same=pinned && (p ? pinned.permit===p : pinned.report===r);
  panel.append(el('h3',row.source||'Source name unreported'),el('p','Permit '+row.number+' · Source '+(row.sid||'unreported')),totals(current));
  addParagraph(panel,statusLabels[status]+'.');
  const controls=el('div',undefined,'compare-actions');
  const pin=el('button',pinned?'Replace comparison source':'Keep this source for comparison');
  pin.id='keep'; pin.type='button';
  pin.onclick=()=>{pinned=current;detail();$('back-to-list').focus({preventScroll:true});};
  const list=el('a','Return to list');
  list.id='back-to-list'; list.href='#listing';
  list.onclick=event=>{
    event.preventDefault();
    const record=$('rows').querySelector('[aria-pressed="true"]');
    record.focus({preventScroll:true});
    record.scrollIntoView({block:'center'});
  };
  controls.append(pin,list);
  panel.append(controls);
  if(pinned){
    const reference=el('section',undefined,'reference');
    reference.append(el('h4','Comparison source · '+(pinned.row.source||'Unnamed source')),el('p','Permit '+pinned.row.number+' · Source '+pinned.row.sid));
    if(same)addParagraph(reference,'Choose another record to compare with this source.');
    else {
      reference.append(totals(pinned));
      addParagraph(reference,statusLabels[pinned.status]+'.');
      showDifferences(reference,pinned);
    }
    const clear=el('button','Clear comparison');
    clear.type='button';clear.onclick=()=>{pinned=null;detail();$('keep').focus({preventScroll:true});};
    reference.append(clear);
    panel.append(reference);
  }
  annualChart(panel,pinned && !same ? [current,pinned] : [current]);
  if(classificationsDiffer(p,r))addParagraph(panel,[p.holder,p.municipality].filter(Boolean).join(' · '));
  else addParagraph(panel,[p?.holder,row.category,row.purpose,row.water,p?.municipality].filter(Boolean).join(' · '));
  showDifferences(panel,current);
  if(p){
    addParagraph(panel,'Register dates: issued '+(p.issued||'unreported')+(p.renewed?', renewed '+p.renewed:'')+', expiry '+(p.expiry||'unreported')+(p.ended?', recorded end '+p.ended:'')+'.');
    addParagraph(panel,'Permitted days per year: '+litres(p.days)+'. Active flag at register extraction: '+(p.active||'unreported')+'.');
    if(history.length){const details=el('details'),term=el('summary','Annual reports matched to this permit source');details.append(term);
      for(const yr of [...history].sort((a,b)=>b.year-a.year))addParagraph(details,yr.year+' · '+litres(yr.amount)+(typeof yr.amount==='number'?' litres':'')+(classificationsDiffer(p,yr)?' · Annual classification differs from register · '+classification(yr):'')+(locationNote(yr)?' · '+locationNote(yr):''));
      panel.append(details);
    }
  } else addParagraph(panel,'This report has no verified register municipality or daily limit in this edition.');
}
function table() {
  const body=$('rows');body.replaceChildren();
  const start=page*pageSize;
  for(const [i,item] of found.slice(start,start+pageSize).entries()){
    const b=el('button',item.row.source||'Unnamed source','record');b.type='button';
    b.append(el('small',item.row.number+' · Source '+item.row.sid+' · '+(item.permit?.municipality||'Municipality unassigned')),el('small',item.row.purpose||'Purpose unreported'));
    if(classificationsDiffer(item.permit,item.report))b.append(el('small','Classifications differ'));
    if(locationNote(item.report))b.append(el('small',locationNote(item.report)));
    const amount=item.report?.amount;
    const limit=item.permit?.limit;
    const annual=item.report?litres(amount)+(Number.isFinite(amount)?' L/year':''):'No matched report';
    const day=item.permit?litres(limit)+(Number.isFinite(limit)?' L/day':''):'No matched limit';
    b.append(el('span',annual+' · '+day,'amounts'));
    b.setAttribute('aria-pressed',String(selected===start+i));
    b.onclick=()=>choose(start+i,'detail');
    body.append(b);
  }
  $('prev').disabled=page===0;$('next').disabled=start+pageSize>=found.length;
  $('page').textContent=found.length?'Page '+(page+1)+' of '+Math.ceil(found.length/pageSize):'No pages';
}
function filters(){
  const val=$('municipality').value.trim();
  const place=!val?'*':val===UNKNOWN?'':catalogue.municipalities.find(m=>normal(m)===normal(val));
  if(place===undefined)throw Error('Select a published municipality from the suggestions, or choose Search all Ontario.');
  return {municipality:place,year:Number($('year').value),query:$('query').value.trim(),purpose:$('purpose').value,view:$('view').value,status:$('status-filter').value};
}
function linkToSearch(){
  const f=applied;
  const url=new URLSearchParams({edition:edition.id,municipality:f.municipality||'-',year:String(f.year),view:f.view});
  for(const [k,v] of [['q',f.query],['purpose',f.purpose],['match',f.status],['sort',$('sort').value]])if(v)url.set(k,v);
  $('share').href='./?'+url+'#filters';
}
function reorder(){
  found=orderSources(original,$('sort').value);
  selected=0;page=0;
  linkToSearch();table();detail();
}
async function run(jump=false){
  const ticket=++serial;
  try {
    const f=filters(),snapshot=edition,manifest=catalogue,currentCache=cache;
    const shards=selectShards(manifest.shards,f.municipality);
    $('message').textContent='Searching the saved edition…';
    $('results').hidden=true;
    $('skip-results').hidden=true;
    const items=[];
    for(let i=0;i<shards.length;i+=5){
      const groups=await Promise.all(shards.slice(i,i+5).map(async ([file])=>{
        if(!/^part-\d{3,}\.json\.gz$/.test(file))throw Error('Invalid saved shard filename.');
        if(!currentCache.has(file))currentCache.set(file,decodeRows(manifest,await json('./data/'+snapshot.id+'/'+file)));
        return currentCache.get(file);
      }));
      if(ticket!==serial)return;
      for(const group of groups)items.push(...group);
    }
    if(ticket!==serial)return;
    if(applied?.year!==f.year)pinned=null;
    original=search(items,f);applied=f;reorder();
    $('results').hidden=false;$('skip-results').hidden=false;$('download').disabled=!found.length;
    $('total').textContent=pretty(found.length)+' '+(f.view==='reports'?'annual source reports':'permit-source rows');
    $('period').textContent=(f.municipality==='*'?'All Ontario municipalities, including unassigned reports':f.municipality||UNKNOWN)+' · '+f.year+' reporting year · '+snapshot.sources[0].file+'.';
    $('message').textContent=found.length?'Select a source to see its permit and reporting evidence.':'No matching rows. Try a broader purpose, municipality or name.';
    if(jump && found.length && matchMedia('(max-width:850px)').matches) $('results').scrollIntoView({block:'start'});
  }catch(e){if(ticket!==serial)return;$('message').textContent=e.message;$('results').hidden=true;$('skip-results').hidden=true;}
}
async function selectEdition(entry,initial=false) {
  const ticket=++serial;
  try{
    if(!entry||!/^\w{20}$/.test(entry.id))throw Error('Invalid edition reference.');
    const manifest=await json('./data/'+entry.id+'/catalogue.json.gz');
    if(ticket!==serial)return;
    edition=entry;catalogue=manifest;cache=new Map();pinned=null;
    $('edition').value=entry.id;
    const oldYear=initial?params.get('year'):$('year').value;
    $('year').replaceChildren(...manifest.years.map(y=>opt(y,y)));
    if(manifest.years.includes(Number(oldYear)))$('year').value=oldYear;
    const oldPurpose=initial?params.get('purpose')||config.defaultPurpose:$('purpose').value;
    $('purpose').replaceChildren(opt('','All purposes'),...manifest.purposes.map(v=>opt(v,v)));
    if(manifest.purposes.includes(oldPurpose))$('purpose').value=oldPurpose;
    $('places').replaceChildren(...[...manifest.municipalities,UNKNOWN].map(v=>opt(v,v)));
    if(initial){
      if(['name','annual','daily'].includes(params.get('sort'))) $('sort').value=params.get('sort');
      const m=params.get('municipality')??config.defaultMunicipality;
      $('municipality').value=m==='*'?'':m==='-'?UNKNOWN:m;
      $('view').value=params.get('view')==='permits'?'permits':'reports';
      $('query').value=(params.get('q')||'').slice(0,200);
      $('status-filter').value=['matched','unmatched'].includes(params.get('match'))?params.get('match'):'';
    }
    sourceFiles();await run();
    if(initial&&params.has('edition')&&params.get('edition')!==entry.id)$('message').textContent+=' The linked edition is no longer retained. Showing the latest published edition.';
    if(initial&&oldYear&&!manifest.years.includes(Number(oldYear)))$('message').textContent+=' The requested reporting year is unavailable. Showing '+$('year').value+'.';
  }catch(e){if(ticket===serial){$('message').textContent=e.message;if(edition)$('edition').value=edition.id;}}
}
$('filters').addEventListener('submit',e=>{e.preventDefault();if(catalogue)run(true);});
$('all').onclick=()=>{if(catalogue){$('municipality').value='';run(true);}};
$('reset').onclick=()=>{
  if(!catalogue)return;
  $('view').value='reports';
  $('year').selectedIndex=0;
  $('municipality').value=config.defaultMunicipality;
  $('query').value=$('sort').value=$('status-filter').value='';
  $('purpose').value=catalogue.purposes.includes(config.defaultPurpose)?config.defaultPurpose:'';
  pinned=null;
  run();
};
$('sort').onchange=()=>{
  reorder();
  if(found.length && matchMedia('(max-width:850px)').matches) $('detail').scrollIntoView({block:'start'});
};
$('edition').onchange=()=>selectEdition(index.editions.find(e=>e.id===$('edition').value));
function turnPage(delta){
  selected=(page+delta)*pageSize;
  page+=delta;table();detail();
  const first=$('rows').firstElementChild;
  first.focus({preventScroll:true});
  $('listing').scrollIntoView({block:'start'});
}
$('prev').onclick=()=>turnPage(-1);
$('next').onclick=()=>turnPage(1);
$('download').onclick=()=>{const u=URL.createObjectURL(new Blob([csv(found,applied.year)],{type:'text/csv;charset=utf-8'}));const a=el('a');a.href=u;a.download='ontario-water-'+applied.view+'-'+applied.year+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
try{
  [index,config]=await Promise.all([json('./data/index.json'),json('./config.json')]);
  $('edition').replaceChildren(...index.editions.map(e=>opt(e.id,e.capturedAt.replace('T',' ').replace('Z',' UTC'))));
  await selectEdition(index.editions.find(e=>e.id===params.get('edition'))||index.editions[0],true);
}catch(e){$('message').textContent='Could not load the saved Ontario register. '+e.message;}

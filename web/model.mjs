export const statusLabels = {
  matched: 'Matched for the full reporting year',
  'no-report': 'No matched annual report for this row',
  'no-permit-source': 'Permit and source ID absent from the register',
  'source-name-differs': 'The published source names differ',
  'term-unknown': 'Permit dates cannot establish the full year',
  'outside-term': 'Report year outside the recorded permit term',
  'partial-year': 'Permit term covers only part of the reporting year',
  'ambiguous-source': 'Ambiguous permit and source ID'
};
export const normal=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export const litres=n=>typeof n==='number'?new Intl.NumberFormat('en-CA',{maximumFractionDigits:6}).format(n):n==='NR'?'Not reported (NR)':n==='NA'?'Not available (NA)':'Unreported';
const unpack=(fields,row)=>Object.fromEntries(fields.map((f,i)=>[f,row[i]]));
export function decodeRows(catalogue,rows) {
  const parse=values=>{
    const r=unpack(catalogue.reportFields,values);
    if(r.status==='matched' && catalogue.locationFlags){
      const key=JSON.stringify([r.number,r.sid,r.year]);
      r.locationCheck=catalogue.locationFlags[key]??'same';
    }
    return r;
  };
  return rows.map(([p,reports])=>({permit:p&&unpack(catalogue.permitFields,p),reports:reports.map(parse)}));
}
export function selectShards(shards,place) {
  if (place==='*')return shards;
  const name=normal(place);
  // Collector normalizes and sorts by Unicode code points. Ontario place labels may have accents.
  const cmp=(a,b)=>{const x=Array.from(a),y=Array.from(b);for(let i=0;i<Math.min(x.length,y.length);i++){if(x[i]!==y[i])return x[i].codePointAt(0)-y[i].codePointAt(0);}return x.length-y.length;};
  return shards.filter(([,a,b])=>cmp(a,name)<=0 && cmp(name,b)<=0);
}
export function search(items, filters) {
  const q=normal(filters.query), result=[];
  for(const item of items) {
    const {permit:p,reports}=item;
    if(filters.municipality!=='*' && normal(p?.municipality)!==normal(filters.municipality))continue;
    const match=reports.find(r=>r.year===filters.year);
    if(filters.view==='permits'&&!p || filters.view==='reports'&&!match)continue;
    const row=filters.view==='reports'?match:p;
    if(filters.purpose && row.category!==filters.purpose)continue;
    const status=match?.status||'no-report';
    if(filters.status==='matched' && status!=='matched' || filters.status==='unmatched' && status==='matched')continue;
    if(q && !normal([row.number,row.sid,row.source,row.category,row.purpose,row.water,p?.holder,p?.municipality].join(' ')).includes(q))continue;
    result.push({row,permit:p,report:match,status,history:reports});
  }
  return result;
}
export function classificationsDiffer(permit,report) {
  return Boolean(permit && report && ['category','purpose','water'].some(k=>normal(permit[k])!==normal(report[k])));
}
export const locationLabels={
  different:'Coordinates differ',unavailable:'Coordinates unavailable',same:'Identical coordinate values'
};
export function csv(results,year) {
  const labels=['Permit number','Source ID','Source name','Permit register municipality','Permit holder','Purpose category','Specific purpose','Maximum litres/day','Year','Reported source litres/year','Match status',
    'Selected view','Permit category','Permit purpose','Permit water type','Annual report category','Annual report purpose','Annual report water type','Classifications differ','Published coordinates'];
  const safe=v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
  const rows=results.map(({row,permit:p,report:r,status})=>[row.number,row.sid,row.source,p?.municipality,p?.holder,row.category,row.purpose,p?.limit,year,r?.amount,statusLabels[status],
    row===p?'Permit sources':'Annual source reports',p?.category,p?.purpose,p?.water,r?.category,r?.purpose,r?.water,p&&r?(classificationsDiffer(p,r)?'Yes':'No'):'',
    p&&r?(locationLabels[r.locationCheck]??'Not checked'):'']);
  return [labels,...rows].map(r=>r.map(safe).join(',')).join('\r\n');
}

// Preserve workbook order for ties. Missing amounts sort after reported zeros.
export function orderSources(rows, order) {
  if (order==='name') {
    const collator=new Intl.Collator('en-CA',{numeric:true,sensitivity:'base'});
    return [...rows].sort((a,b)=>collator.compare(a.row.source,b.row.source));
  }
  if (!['annual','daily'].includes(order)) return rows;
  const quantity=item=>order==='annual'?item.report?.amount:item.permit?.limit;
  return [...rows].sort((a,b)=>{
    const x=quantity(a),y=quantity(b);
    if (!Number.isFinite(x)) return Number.isFinite(y)?1:0;
    return Number.isFinite(y)?y-x:-1;
  });
}

// Only paired, full-year records belong in a source's time series.
export function annualSeries(sources, years) {
  const rows=[...years].sort((a,b)=>a-b).map(year=>({
    year,
    reports:sources.map(item=>item.permit
      ?item.history.find(report=>report.year===year && report.status==='matched')
      :undefined)
  }));
  const amounts=rows.flatMap(row=>row.reports.map(report=>report?.amount)).filter(Number.isFinite);
  return {rows,maximum:Math.max(0,...amounts)};
}

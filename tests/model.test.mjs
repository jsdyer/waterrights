import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeRows,selectShards,search,litres,csv,classificationsDiffer} from '../web/model.mjs';
const catalogue={permitFields:['number','sid','source','holder','municipality','category','purpose','limit'],reportFields:['year','number','sid','source','category','purpose','water','amount','status']};
const data=decodeRows(catalogue,[[['P1','1','River','Club','Guelph','Commercial','Golf',900],[[2022,'P1','1','River','Commercial','Golf','Surface',0,'matched']]],[null,[[2022,'P7','2','Pond','Commercial','Golf','Surface','NR','partial-year']]]]);
const filter={view:'reports',purpose:'',municipality:'*',query:'',status:'',year:2022};
test('municipality, year, view, category and keyword operate separately',()=>{
  assert.equal(search(data,filter).length,2);
  assert.equal(search(data,{...filter,status:'matched',query:' CLUB ',municipality:'guelph',purpose:'Commercial'})[0].report.amount,0);
  assert.equal(search(data,{...filter,year:2021}).length,0);
  assert.equal(search(data,{...filter,view:'permits',year:2021})[0].status,'no-report');
  assert.equal(search(data,{...filter,municipality:''})[0].permit,null);
});
test('quantity and CSV distinguish NR, missing and zero and shield formula-leading text',()=>{
  assert.equal(litres(0),'0');assert.notEqual(litres(null),litres('NR'));
  const rows=search(data,filter);rows[0].row.source='=SUM(X)';
  const file=csv(rows,2022);
  assert.ok(file.includes('"\'=SUM(X)"'));assert.ok(file.includes('"0"'));assert.ok(file.includes('"NR"'));
});
test('a municipality only fetches relevant shards on both boundaries',()=>{
  const ranges=[['1','','guelph',2],['2','guelph','ottawa',4],['3','regina','toronto',2]];
  assert.equal(selectShards(ranges,'Guelph').length,2);assert.equal(selectShards(ranges,'*').length,3);assert.equal(selectShards(ranges,'').length,1);
});

test('paired classifications remain distinct in both views and the export',()=>{
  const permit={number:'111',sid:'1',source:'Well',category:'Water Supply',purpose:'Municipal',water:'Ground Water'};
  const report={...permit,year:2022,category:'Industrial',purpose:'Other',amount:0,status:'matched'};
  assert.equal(classificationsDiffer(permit,report),true);
  assert.equal(classificationsDiffer(permit,{...permit,water:'GROUND  WATER'}),false);
  assert.equal(classificationsDiffer(permit,{...permit,water:'Surface Water'}),true);
  assert.equal(classificationsDiffer(permit,null),false);
  assert.equal(classificationsDiffer(null,report),false);
  for(const view of ['permits','reports']){
    const rows=search([{permit,reports:[report]}],{...filter,view});
    assert.equal(rows[0].status,'matched');
    assert.equal(rows[0].row.category,view==='permits'?'Water Supply':'Industrial');
    assert.ok(csv(rows,2022).endsWith('"Water Supply","Municipal","Ground Water","Industrial","Other","Ground Water","Yes","Not checked"'));
  }
  assert.ok(csv(search(data,filter),2022).endsWith('""'));
});

test('coordinate notes stay with the same source and year and leave old editions unchecked',()=>{
  const flags={'["P1","1",2022]':'different'};
  const pairs=[[['P1','1','River','Club','Guelph','Commercial','Golf',900],[
    [2022,'P1','1','River','Commercial','Golf','Surface',0,'matched'],
    [2020,'P1','1','River','Commercial','Golf','Surface',25,'matched']]]];
  const checked=decodeRows({...catalogue,locationFlags:flags},pairs);
  assert.equal(checked[0].reports[0].locationCheck,'different');
  assert.equal(checked[0].reports[1].locationCheck,'same');
  assert.equal(decodeRows(catalogue,pairs)[0].reports[0].locationCheck,undefined);
  assert.ok(csv(search(checked,filter),2022).endsWith('"Coordinates differ"'));
});

test('withdrawals and daily limits rank independently, with zero before missing values',async()=>{
  const {orderSources}=await import('../web/model.mjs');
  const first={permit:{limit:60},report:{amount:0}};
  const second={permit:{limit:20},report:{amount:360}};
  const missing={permit:null,report:{amount:'NR'}};
  const rows=[missing,first,second];
  assert.deepEqual(orderSources(rows,'annual'),[second,first,missing]);
  assert.deepEqual(orderSources(rows,'daily'),[first,second,missing]);
  assert.deepEqual(orderSources(rows,''),[missing,first,second]);
});

test('year comparisons use a shared annual scale, keep gaps, and require a permit match',async()=>{
  const {annualSeries}=await import('../web/model.mjs');
  const report=(year,amount,status='matched')=>({year,amount,status});
  const lake={permit:{limit:9999},history:[report(2019,0),report(2020,770),report(2022,890,'partial-year')]};
  const well={permit:{limit:1400},history:[report(2022,'NR'),report(2019,870)]};
  const orphan={permit:null,history:[report(2022,1200,'no-permit-source')]};
  const {maximum,rows}=annualSeries([lake,well,orphan],[2022,2020,2019]);
  assert.equal(maximum,870);
  assert.deepEqual(rows.map(r=>r.year),[2019,2020,2022]);
  assert.deepEqual(rows.map(r=>r.reports.map(item=>item?.amount)),[
    [0,870,undefined],[770,undefined,undefined],[undefined,'NR',undefined]]);
  assert.equal(annualSeries([orphan],[2022]).maximum,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeRows,selectShards,search,litres,csv} from '../web/model.mjs';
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

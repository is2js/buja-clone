import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import test from 'node:test';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import {distanceMeters} from '../src/walking.js';

test('broker shards cover the selected catchments and keep one public identity per office',async()=>{
  const sites=[...guide.sites,...guide.comparisonSites];
  const dir=new URL('../src/opening-guide/broker-data/',import.meta.url);
  assert.deepEqual((await readdir(dir)).sort(),sites.map(s=>s.id+'.json').sort());
  const offices=new Map();
  for(const site of sites){
    const rows=JSON.parse(await readFile(new URL(site.id+'.json',dir)));
    assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
    assert.ok(rows.some(row=>row.meters>1000),site.name+' 1.5km 추가 중개사');
    let prev=0;
    for(const row of rows){
      assert.ok(row.name && row.address && row.asOf && /^(seoul|yongin|suwon|seongnam)$/.test(row.source));
      assert.match(row.id,/^broker-[a-f0-9]{20}$/);
      assert.ok(row.phone===null || /^(?:0\d{1,2}-\d{3,4}|1[568]\d{2})-\d{4}$/.test(row.phone));
      if(row.phoneSourceUrl){
        assert.match(row.phoneSourceUrl,/^https:\/\//);
        assert.match(row.phoneAsOf,/^\d{4}-\d{2}-\d{2}$/);
      }
      assert.ok(row.meters>=prev && row.meters<=1500);
      assert.ok(Math.abs(row.meters-distanceMeters(site.coordinate,row.coordinate))<=1.1);
      prev=row.meters;
      const {meters,...identity}=row;
      if(offices.has(row.id))assert.deepEqual(identity,offices.get(row.id));
      offices.set(row.id,identity);
    }
  }
  assert.ok([...offices.values()].some(r=>r.phone && r.source==='seoul'));
  assert.ok([...offices.values()].some(r=>r.phone && r.source==='yongin'));
  assert.ok([...offices.values()].some(r=>r.phone==null));
});

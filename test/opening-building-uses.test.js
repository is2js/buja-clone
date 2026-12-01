import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {distanceMeters} from '../src/walking.js';

const read=(path)=>JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const catalog=read('../src/opening-guide-data.json');
const sites=[...catalog.sites,...catalog.comparisonSites];

test('candidate building-use shards locate one active register per address and honor the walking-survey radii',()=>{
  const evidence=new Map();
  for(const site of sites){
    const data=read('../src/opening-guide/building-use-data/'+site.id+'.json');
    assert.equal(data.siteId,site.id);
    assert.match(data.asOf,/^\d{4}-\d{2}$/);
    assert.match(data.coordinateDate,/^\d{4}-\d{2}-\d{2}$/);
    assert.ok(data.sourceUrl.endsWith('/15044720/fileData.do'));
    assert.ok(data.coordinateSource.endsWith('/15083033/fileData.do'));
    assert.equal(new Set(data.items.map(row=>row.address)).size,data.items.length);
    assert.ok(data.items.every((row,i)=>!i || data.items[i-1].meters<=row.meters));
    for(const {meters,...row} of data.items){
      assert.ok(row.name && row.address && row.mainUse);
      assert.ok(['first','mixed'].includes(row.status));
      if(row.status==='first')assert.match(row.mainUse.replace(/\s/g,''),/^제?1종근린생활시설$/);
      const distance=distanceMeters(site.coordinate,row.coordinate);
      assert.ok(Math.abs(meters-distance)<1);
      assert.equal(meters<=500,distance<=500);
      assert.equal(meters<=1000,distance<=1000);
      assert.ok(meters<=1500);
      if(evidence.has(row.id))assert.deepEqual(evidence.get(row.id),row);
      else evidence.set(row.id,row);
    }
  }
  assert.ok(evidence.size>0);
});

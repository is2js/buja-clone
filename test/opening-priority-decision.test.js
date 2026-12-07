import test from 'node:test';
import assert from 'node:assert/strict';
import drives from '../src/opening-priority/drives.json' with {type:'json'};
import {rankCandidates,priorityData} from '../src/opening-priority/model.js';
import {comparableRent,quoteScenario} from '../src/opening-priority/decision.js';

test('comparable quotes can qualify an unpriced street without replacing the published ranking',()=>{
  const rows=rankCandidates(), leader=rows[0], unknown=rows.find(c=>c.rent.kind==='unknown' && c.upperScore>=leader.score);
  const origin=priorityData.origin.coordinate;
  const limit=comparableRent(unknown,leader.score,'capital',origin);
  assert.ok(limit>=100 && limit<300);
  assert.equal(quoteScenario(unknown,limit,'capital',origin,rows).rank,1);
  assert.ok(quoteScenario(unknown,limit+1,'capital',origin,rows).rank>1);
  assert.equal(quoteScenario(unknown,'','capital',origin,rows),null);
  assert.equal(unknown.rank,null);
});
test('both public-road directions and snapped endpoints belong to the same regional anchors',()=>{
  assert.deepEqual(drives.origin,priorityData.origin.coordinate);
  assert.deepEqual(Object.keys(drives.sites).sort(),priorityData.sites.map(s=>s.id).sort());
  for(const s of priorityData.sites){
    const r=drives.sites[s.id];
    assert.deepEqual(r.coordinate,s.coordinate);
    if(r.outM!==undefined)assert.ok(r.outM>0 && r.backM>0 && r.outSeconds>0 && r.backSeconds>0 && r.snapM<=150);
  }
});

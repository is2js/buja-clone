import test from 'node:test';
import assert from 'node:assert/strict';
import walks from '../src/regional-guide/walks.json' with {type:'json'};
import med from '../src/regional-guide/medical-context.json' with {type:'json'};
import gimhae from '../src/gimhae-clinics.json' with {type:'json'};
import namhae from '../src/namhae-clinics.json' with {type:'json'};
import geo from '../src/namhae-regions.json' with {type:'json'};
import transit from '../src/gimhae-transit.json' with {type:'json'};
import {distanceMeters} from '../src/walking.js';
import {visitDirectory} from '../src/gimhae-guide/evaluation.js';
import {orderDirectory,referralContext} from '../src/regional-guide/context.js';

test('each published walk belongs to a real regional institution, anchor and verified network',()=>{
  const anchors=transit.stations.map(s=>({id:s.id,coordinate:[s.lng,s.lat],roster:gimhae}));
  anchors.push({id:'namhae-county-hall',coordinate:geo.hall.coordinate,roster:namhae});
  for(const a of anchors){
    const {coordinate,facilities}=walks.sites[a.id];
    assert.deepEqual(coordinate,a.coordinate);
    const eligible=visitDirectory(a.roster).filter(p=>p.coordinate && distanceMeters(coordinate,p.coordinate)<=1500);
    assert.deepEqual(new Set(Object.keys(facilities)),new Set(eligible.map(p=>p.coordinate.join(','))));
    for(const [key,r] of Object.entries(facilities)){
      if(r.reason){assert.ok(!r.path && !r.minutes);continue;}
      assert.ok(r.path.length>=2 && r.meters>0);
      assert.ok(r.snap.every(d=>d<=50));
      assert.ok(distanceMeters(r.path.at(-1),key.split(',').map(Number))<=50.5);
      assert.ok(distanceMeters(r.start,r.path[0])<=50.5);
      assert.ok(r.minutes>=Math.ceil((r.meters-.5)/4000*60) && r.minutes<=Math.ceil((r.meters+.5)/4000*60));
    }
  }
});

test('HIRA visit details and nearby context use the underlying quarter and separate registries',()=>{
  for(const [region,roster] of Object.entries({namhae,gimhae})){
    assert.equal(med.source.asOf,roster.source.asOf);
    assert.deepEqual(new Set(Object.keys(med.regions[region].details)),new Set(roster.facilities.map(f=>f.id)));
    assert.ok(med.regions[region].nearby.every(r=>!r.kind.includes('치과')));
  }
  const small=referralContext('namhae',geo.hall.coordinate,500);
  const large=referralContext('namhae',geo.hall.coordinate,1500);
  assert.ok(small.length && small.length<=large.length);
  assert.ok(small.every(r=>r.meters<=500 && large.some(l=>l.id===r.id)));
});
test('sorting by opening and closure dates keeps the input distance order reusable',()=>{
  const rows=[{id:1,openedOn:'2012-01-01'},{id:2,openedOn:'2011-01-01',closedOn:'2026-06-12'},{id:3,openedOn:'2025-04-01'}];
  assert.deepEqual(orderDirectory(rows,'opened').map(r=>r.id),[2,3,1]);
  assert.deepEqual(orderDirectory(rows,'distance').map(r=>r.id),[1,2,3]);
});

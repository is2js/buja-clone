import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {buildAreas,officeRadii,rankAreas} from '../src/namhae-guide/analysis.js';
import {distanceMeters} from '../src/walking.js';
import {fitMapBounds,visibleMapTiles} from '../src/map.js';

const read = name=>JSON.parse(readFileSync(new URL('../src/namhae-'+name+'.json',import.meta.url)));
const [geo,market,medical,brokers] = ['regions','market','clinics','brokers'].map(read);
const towns = buildAreas(geo,market,medical);

test('county, town and legal-ri totals reconcile for the published geography',()=>{
  assert.equal(towns.length,10);
  const villages = towns.flatMap(t=>t.villages);
  assert.equal(new Set(villages.map(v=>v.code)).size,79);
  for (const field of ['population','age65Plus','households','shops']) {
    assert.equal(towns.reduce((s,t)=>s+t[field],0),market.county[field]);
    for (const t of towns) assert.equal(t.villages.reduce((s,v)=>s+v[field],0),t[field]);
  }
  assert.equal(towns.reduce((s,t)=>s+t.rows.length,0),medical.facilities.length);
  assert.equal(villages.find(v=>v.code===geo.hall.riCode).name,'서변리');
});

test('supply uses registered addresses even when the representative point is across a boundary',()=>{
  for (const row of medical.facilities.filter(r=>r.pointRi && r.ri!==r.pointRi)) {
    const assigned = towns.flatMap(t=>t.villages).filter(v=>v.rows.some(r=>r.id===row.id));
    assert.equal(assigned.length,1);
    assert.equal(assigned[0].name,row.ri);
  }
});

test('like-unit ranks allow ties and withhold only the affected practice on unresolved supply',()=>{
  const base = {population:3000,shops:30,rows:[],unknown:[]};
  const peer = {...base,name:'가',code:'1'}, tied = {...base,name:'나',code:'2'};
  const missing = {...base,name:'다',code:'3',unknown:[{kind:'clinic'}]};
  const western = rankAreas([peer,tied,missing],'clinic');
  assert.deepEqual(western.map(r=>r.rank),[1,1,null]);
  assert.deepEqual(rankAreas([peer,tied,missing],'koreanClinic').map(r=>r.rank),[1,1,1]);
  assert.equal(rankAreas([{...peer,shops:null}],'clinic')[0].score,null);
  for (const r of rankAreas(towns,'koreanClinic')) assert.ok(r.score>=0 && r.score<=100);
});

test('market rings and office telephone directory use the same county hall location',()=>{
  assert.deepEqual(market.office.coordinate,geo.hall.coordinate);
  assert.deepEqual(brokers.coordinate,geo.hall.coordinate);
  let previousShops=0, previousOffices=0;
  for (const r of officeRadii) {
    const ring = brokers.rings[r];
    assert.ok(ring.count>=previousOffices && ring.callable<=ring.count);
    assert.equal(ring.offices.length,Math.min(3,ring.callable));
    for (const office of ring.offices) {
      assert.match(office.phone,/^055-/);
      assert.ok(distanceMeters(office.coordinate,geo.hall.coordinate)<=r);
    }
    assert.ok(market.office.rings[r].shops>=previousShops);
    previousOffices=ring.count;
    previousShops=market.office.rings[r].shops;
  }
});

test('field views retain real street tiles for every town and its offshore islands on mobile',()=>{
  for(const area of geo.regions){
    const view=fitMapBounds(area.bbox,.13,{width:375,height:520});
    const tiles=visibleMapTiles(view,'osm',true);
    assert.ok(tiles.length>0 && tiles.length<32);
  }
  assert.equal(brokers.offices.length,brokers.officesLocated);
  assert.ok(brokers.offices.every(row=>Array.isArray(row.coordinate) && (!row.phone || row.phone.startsWith('055-'))));
});

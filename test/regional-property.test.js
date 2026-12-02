import assert from 'node:assert/strict';
import {test} from 'node:test';
import {regionalCatchment,regionalHousingCoverage,regionalBuildingUse,firstKindInArea,nearbyFirstKind,propertySources} from '../src/regional-guide/property.js';
import gimhaeStations from '../src/gimhae-transit.json' with {type:'json'};
import gimhaeRings from '../src/gimhae-catchment.json' with {type:'json'};
import namhaeRegions from '../src/namhae-regions.json' with {type:'json'};
import clinics from '../src/namhae-clinics.json' with {type:'json'};

test('the same coordinates reproduce all existing Gimhae station catchments including unknown coverage',()=>{
  for (const site of gimhaeStations.stations) {
    for (const radius of [500,1000,1500]) {
      const found=regionalCatchment('gimhae',[site.lng,site.lat],radius);
      const expected=gimhaeRings.sites[site.id][radius];
      assert.equal(found.households,expected.households);
      assert.deepEqual(found.complexes.map(c=>c.id).sort(),expected.complexes.map(c=>c.id).sort());
    }
  }
});

test('medical neighbourhoods are recalculated from the selected practice and expand monotonically',()=>{
  const seen = new Set();
  for (const clinic of clinics.facilities) {
    const small = regionalCatchment('namhae',clinic.coordinate,500);
    const big = regionalCatchment('namhae',clinic.coordinate,1500);
    const ids = new Set(big.complexes.map(c=>c.id));
    assert.equal(ids.size,big.complexes.length);
    assert.ok(small.complexes.every(c=>ids.has(c.id)));
    assert.equal(big.households,big.complexes.length ? big.complexes.reduce((n,c)=>n+c.households,0) : null);
    seen.add(big.households);
    for(const row of big.complexes) assert.ok(row.distanceM>=0 && row.distanceM<=1500);
  }
  assert.ok(seen.size>1);
  assert.ok(regionalHousingCoverage('namhae').matched <= regionalHousingCoverage('namhae').total);
  assert.equal(regionalCatchment('namhae',[0,0],500).households,null);
});

test('title-register address evidence, legal-area subsets and radius choices have independent scopes',()=>{
  const {coordinate,riCode} = namhaeRegions.hall;
  const local=nearbyFirstKind('namhae',coordinate,500);
  assert.ok(local.length>0 && local.every(b=>b.meters<=500 && ['first','mixed'].includes(b.status)));
  const village=firstKindInArea('namhae',riCode,coordinate);
  const town=firstKindInArea('namhae',riCode.slice(0,8)+'00',coordinate);
  const ids=new Set(town.map(b=>b.id));
  assert.ok(village.length>0 && village.every(r=>r.legalCode===riCode && ids.has(r.id)));
  assert.ok(town.length>village.length);
  assert.equal(regionalBuildingUse('namhae','missing-id'),null);
  const confirmed=clinics.facilities.map(r=>regionalBuildingUse('namhae',r.id)).filter(Boolean);
  assert.ok(confirmed.length);
  assert.ok(confirmed.every(b=>b.address && b.mainUse && b.sourceUrl.startsWith('https://www.data.go.kr/')));
  assert.ok(propertySources('namhae').every(s=>s.url && s.asOf));
});

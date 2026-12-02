import test from 'node:test';
import assert from 'node:assert/strict';
import transit from '../src/gimhae-transit.json' with {type:'json'};
import clinics from '../src/gimhae-clinics.json' with {type:'json'};
import trade from '../src/gimhae-shops.json' with {type:'json'};
import housing from '../src/gimhae-catchment.json' with {type:'json'};
import {evaluateCatchments,localRanking,visitDirectory} from '../src/gimhae-guide/evaluation.js';
import {rankOpeningSites} from '../src/opening-guide/ranking.js';
import {guideRadii} from '../src/opening-guide/radii.js';
import {distanceMeters} from '../src/walking.js';

test('a dated permit updates a mapped registration once and leaves the ranking snapshot intact', () => {
  const facts = {facilities:[{id:'quarter-id',kind:'koreanClinic',coordinate:[128.87,35.23],staff:2}],
    licensing:{source:{asOf:'2026-12-01',label:'김해시 인허가'}},
    events:[{id:'permit-id',matchedId:'quarter-id',coordinate:null,openedOn:'2014-02-04',closedOn:'2026-10-18'},
      {id:'new',kind:'koreanClinic',openedOn:'2026-11-12',coordinate:[128.871,35.23]},
      {id:'unlocated',coordinate:null}]};
  const visits = visitDirectory(facts);
  assert.equal(visits.length,2);
  const closed=visits.find(r=>r.id==='quarter-id');
  assert.equal(closed.closedOn,'2026-10-18');
  assert.deepEqual(closed.coordinate,facts.facilities[0].coordinate);
  assert.equal(facts.facilities[0].closedOn,undefined);
  assert.equal(visits.find(r=>r.id==='new').openingReportAsOf,'2026-12-01');
});
const sites = evaluateCatchments(transit,clinics,trade,housing);
const siteIds = sites.map(site => site.id);

test('uses the active KTX premises and the Gimhae school, and joins all station datasets by ID', () => {
  const ids = ['gayadae','jangsin','yeonji','suro','jinyeong'].sort();
  assert.deepEqual(siteIds.toSorted(),ids);
  assert.deepEqual(Object.keys(housing.sites).sort(),ids);
  assert.deepEqual(Object.keys(trade.sites).sort(),ids);
  for (const site of sites) assert.deepEqual(trade.centers[site.id],site.coordinate);

  const school = transit.school;
  assert.equal(school.name,'김해신명초등학교');
  const distance = distanceMeters(sites.find(site => site.id === 'gayadae').coordinate,[school.lng,school.lat]);
  assert.ok(Math.abs(distance - 469) < 20);
  const ktx = sites.find(site => site.id === 'jinyeong');
  assert.match(ktx.address,/진영읍 김해대로 809/);
  assert.ok(distanceMeters(ktx.coordinate,[128.7739252,35.29857567]) < 100);
  assert.ok(distanceMeters(ktx.coordinate,[128.730003,35.303802]) > 3500);
});

test('counts distinct apartments and registered medical facilities within each exact radius', () => {
  assert.equal(new Set(clinics.facilities.map(row => row.id)).size,clinics.facilities.length);
  for (const site of sites) {
    let previousShops = 0;
    const previousApartments = new Set();
    for (const radius of guideRadii) {
      const ring = site.rings[radius], homes = housing.sites[site.id][radius];
      const shopData = trade.sites[site.id][radius];
      const within = clinics.facilities.filter(f => distanceMeters(f.coordinate,site.coordinate) <= radius);
      const korean = within.filter(f => f.kind === 'koreanClinic');
      assert.equal(ring.korean,korean.length);
      assert.equal(ring.musculoskeletal,within.filter(f => f.kind === 'clinic').length);
      assert.equal(site.staffing[radius].korean.known,korean.filter(f => Number.isInteger(f.staff) && f.staff >= 0).length);
      assert.equal(ring.shops,shopData.shops);
      assert.equal(shopData.shops,Object.values(shopData.mix).reduce((sum,value) => sum + value,0));
      assert.ok(ring.shops >= previousShops);
      previousShops = ring.shops;
      const ids = new Set(homes.complexes.map(a => a.id));
      assert.equal(ids.size,homes.complexCount);
      for (const id of previousApartments) assert.ok(ids.has(id));
      for (const a of homes.complexes) {
        const distance = distanceMeters(site.coordinate,a.coordinate);
        assert.ok(distance <= radius);
        assert.ok(Math.abs(a.meters - distance) <= 0.501);
        previousApartments.add(a.id);
      }
      const sum = homes.complexes.reduce((total,a) => total + a.households,0);
      assert.equal(homes.households,ids.size ? sum : null);
    }
  }
});

test('shares the existing scoring model for comparable light-rail stations, keeping KTX out of ranks', () => {
  const local = sites.filter(s => s.id !== 'jinyeong');
  for (const practice of ['korean','western']) for (const radius of guideRadii) {
    const results = localRanking(sites,practice,radius);
    const ranked = results.filter(row => row.siteId !== 'jinyeong');
    const expected = rankOpeningSites(local,practice,radius,ranked[0].basis);
    const fields = r => [r.siteId,r.rank,r.score,r.maxScore,r.tied,r.components.map(p => [p.id,p.points,p.included])];
    assert.deepEqual(ranked.map(fields),expected.map(fields));
    const ktx = results.find(r => r.siteId === 'jinyeong');
    assert.equal(ktx.rank,null);
    assert.equal(ktx.comparison,true);
  }
});

test('withholds ranks when required supply or shop coverage is unknown, preserving recorded zero', () => {
  const example = sites.find(s => s.id === 'gayadae');
  const byId = (dataset,id) => localRanking(dataset,'korean',1000).find(row => row.siteId === id);
  for (const changes of [{shops:null},{departmentUnknown:1}]) {
    const site = {...example,rings:{...example.rings,1000:{...example.rings[1000],...changes}}};
    const row = byId([site,...sites.filter(s => s.id !== site.id)],site.id);
    assert.equal(row.rank,null);
    assert.equal(row.score,null);
    assert.ok(row.missing.length > 0);
  }
  const zero = {...example,rings:{...example.rings,1000:{...example.rings[1000],shops:0}}};
  const component = byId([zero,...sites.filter(s => s.id !== zero.id)],zero.id).components.find(c => c.id === 'shops');
  assert.equal(component.value,0);
  assert.equal(component.points,0);
});

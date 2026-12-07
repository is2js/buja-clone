import test from 'node:test';
import assert from 'node:assert/strict';
import {study,clinicsFor} from '../src/clinic-location-study/evidence.js';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import housing from '../public/data/real/apartments/catchment.json' with {type:'json'};
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {siteClinicDirectory} from '../src/clinic-lifecycle.js';
import {distanceMeters} from '../src/walking.js';

test('all supported catchments use the reconciled active list once per institution and radius',()=>{
  const sites = [...guide.sites,...guide.comparisonSites].filter(s=>s.lines.includes('신분당선') || s.lines.includes('수인분당선') || s.id==='daejang');
  assert.deepEqual(new Set(study.anchors.map(a=>a.id)),new Set(sites.map(s=>s.id)));
  const main = sites.filter(s=>s.lines.includes('신분당선')).map(s=>s.id);
  assert.deepEqual(study.anchors.slice(0,main.length).map(s=>s.id),main);
  const asOf = guide.sources.find(s=>s.id==='hira').asOf;
  const ids = new Set();
  for (const site of sites) {
    const current = siteClinicDirectory(site,asOf,1500).listedFacilities.filter(r=>r.kind==='koreanClinic' && !r.closedOn);
    for (const row of current) ids.add(row.id);
    for (const radius of [500,1000,1500]) {
      assert.deepEqual(new Set(clinicsFor(site.id,radius).map(c=>c.id)),new Set(current.filter(r=>r.exactMeters<=radius).map(r=>r.id)));
    }
  }
  assert.equal(study.clinics.length, ids.size);
  assert.deepEqual(new Set(study.clinics.map(r=>r.id)),ids);
  assert.ok(study.clinics.some(c=>c.anchors.length>1));
  assert.equal(clinicsFor('all',1000).length,new Set(clinicsFor('',1000).map(c=>c.id)).size);
});

test('surroundings belong to the clinic, walking estimates to the matched origin and date',()=>{
  const counts = value => Number.isSafeInteger(value) && value>=0;
  const mapClinics = [...study.clinics,...study.nearbyClinics];
  assert.equal(new Set(mapClinics.map(c=>c.id)).size,mapClinics.length);
  assert.ok(study.nearbyClinics.length>0);
  for (const id of ['gangnam','gwanggyo','sunae']) {
    assert.ok(clinicsFor(id).some(c=>c.shops.daily>0));
  }
  for (const c of study.clinics) {
    assert.ok(c.sourceUrl.startsWith('https://'));
    const q = getApartmentCatchment(housing,c.coordinate,study.coverage.housingRadiusM);
    assert.equal(c.housing.households,q.households);
    assert.equal(c.housing.complexes,q.complexes.length);
    // Competitors beyond the study boundary can also be counted.
    const knownOthers = mapClinics.filter(o=>o.id!==c.id && distanceMeters(c.coordinate,o.coordinate)<=study.coverage.competitionRadiusM);
    assert.equal(c.competition.korean,knownOthers.length);
    assert.ok(counts(c.competition.korean) && counts(c.competition.western));
    assert.equal(c.shops.daily,c.shops.education+c.shops.services+c.shops.retail);
    assert.ok(c.shops.total>=c.shops.daily);
    for (const membership of c.anchors) {
      const anchor = study.anchors.find(a=>a.id===membership.id);
      assert.equal(membership.meters, Math.ceil(distanceMeters(anchor.coordinate,c.coordinate)));
      if (membership.walk) {
        assert.ok(membership.walk.from && membership.walk.meters>0);
        assert.equal(membership.walk.minutes,Math.max(1,Math.ceil(membership.walk.meters*60/4000)));
      }
    }
  }
  for (const source of study.sources) assert.ok(source.asOf && source.url.startsWith('https://') && source.label);
});

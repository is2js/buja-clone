import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {selectRecommendedBuildings} from '../src/opening-guide/recommended-buildings.js';
import {guideRadii} from '../src/opening-guide/radii.js';
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {distanceMeters} from '../src/walking.js';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const catalog = json('../src/opening-guide-data.json');
const sites = [...catalog.sites, ...catalog.comparisonSites];
const recommendations = json('../src/opening-guide/recommended-building-data.json');
const apartments = json('../public/data/real/apartments/catchment.json');

test('every radius reconciles its first-use registers, exclusions, displayed ranks and scores', () => {
  assert.deepEqual(Object.keys(recommendations.sites).sort(), sites.map(site => site.id).sort());
  for (const site of sites) {
    const ledger = json('../src/opening-guide/building-use-data/' + site.id + '.json');
    for (const radius of guideRadii) {
      const ring = selectRecommendedBuildings(recommendations, site.id, radius);
      const eligible = ledger.items.filter(b => b.status === 'first' && b.meters <= radius);
      assert.equal(ring.eligibleCount, eligible.length);
      assert.equal(Object.values(ring.exclusions).reduce((a,b) => a+b, 0) + ring.comparedCount, eligible.length);
      assert.equal(ring.items.length, Math.min(3, ring.comparedCount));
      assert.equal(new Set(ring.items.map(b => b.id)).size, ring.items.length);
      const ordered = ring.items.toSorted((a,b) => b.score-a.score || b.households-a.households ||
        a.koreanClinics-b.koreanClinics || a.meters-b.meters || a.id.localeCompare(b.id));
      assert.deepEqual(ring.items, ordered);
      for (const [index, row] of ring.items.entries()) {
        assert.equal(row.rank, index+1);
        const building = eligible.find(b => b.id === row.id);
        assert.deepEqual(row.coordinate, building.coordinate);
        assert.equal(row.address, building.address);
        assert.equal(typeof row.ledgerDetails.wing, 'string');
        assert.ok(row.ledgerDetails.floors === null || row.ledgerDetails.floors > 0);
        assert.deepEqual(row.components, {
          housing: Math.round(35 * Math.min(row.households / 3000, 1)),
          competition: Math.round(25 / (1 + row.koreanClinics / 4)),
          pain: Math.round(15 / (1 + row.painClinics / 6)),
          shops: Math.round(15 * Math.min(row.shops / 150, 1)),
          access: Math.round(10 * Math.max(0, 1 - row.meters / 1500)),
        });
        assert.equal(row.score, Object.values(row.components).reduce((a,b) => a+b));
        assert.ok(row.housingSources.every(key => ring.sources.housing.some(source => source.key === key)));
      }
    }
  }
  assert.throws(() => selectRecommendedBuildings(recommendations, 'missing', 1000));
  assert.throws(() => selectRecommendedBuildings(recommendations, 'pangyo', 1));
});

test('building catchments agree with the independently indexed apartment and clinic lists', () => {
  for (const site of sites) {
    for (const radius of guideRadii) {
      for (const row of recommendations.sites[site.id][radius].items) {
        const homes = getApartmentCatchment(apartments, row.coordinate, 500);
        assert.equal(row.households, homes.households);
        assert.equal(row.complexCount, homes.complexes.length);
        assert.equal(row.knownComplexes, homes.complexes.length-homes.missingCount);
        if (row.meters <= 1000) {
          // This building's entire 500 m circle fits in the station snapshot's 1.5 km extent.
          const nearby = site.nearby.filter(n => distanceMeters(n.coordinate, row.coordinate) <= 500);
          assert.equal(row.koreanClinics, nearby.filter(n => n.kind === 'koreanClinic').length);
          assert.equal(row.painClinics, nearby.filter(n => n.kind === 'clinic' && (n.pain || n.orthopedics)).length);
        }
      }
    }
  }
});

test('a withheld shortlist retains its coverage and never borrows from a larger radius', () => {
  const withheld = {
    eligibleCount:2, comparedCount:0, items:[],
    exclusions:{dedicated:0, occupied:1, unmatchedAddress:0, housing:1, departments:0},
  };
  const larger = {eligibleCount:3, comparedCount:1, items:[{id:'outside-the-small-circle'}]};
  const snapshot = {sites:{sample:{500:withheld, 1000:larger}}, sources:{}};
  const result = selectRecommendedBuildings(snapshot, 'sample', 500);
  assert.deepEqual(result.items, []);
  assert.equal(result.exclusions.occupied + result.exclusions.housing, result.eligibleCount);
});

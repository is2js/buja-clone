import test from 'node:test';
import assert from 'node:assert/strict';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import {directoryFacilities} from '../src/clinic-directory-updates.js';
import {siteClinicDirectory} from '../src/clinic-lifecycle.js';

const cutoff = guide.sources.find(source => source.id === 'hira').asOf;
const sites = [...guide.sites, ...guide.comparisonSites];
const clinicName = '경희롭다한의원';

test('the October permit appears in each relevant display radius without changing quarterly competitors', () => {
  // Keep this historical regression independent of future quarterly data releases.
  const date = '2026-09-30';
  const distances = {};
  for (const site of sites) {
    const snapshot = {...site, nearby:site.nearby.filter(row => row.name !== clinicName)};
    const displayed = siteClinicDirectory(snapshot, date, 1500).listedFacilities;
    const added = displayed.filter(row => row.name === clinicName);
    if (!added.length) continue;
    assert.equal(added.length, 1);
    assert.equal(snapshot.nearby.some(row=>row.name===clinicName),false);
    assert.equal(added[0].supplemental.dateKind, 'permit');
    for (const range of [500,1000,1500]) {
      assert.equal(siteClinicDirectory(snapshot,date,range).listedFacilities.some(row => row.name === clinicName), added[0].meters <= range);
    }
    distances[site.id] = added[0].meters;
  }
  assert.deepEqual(distances, {sunae:106, seohyeon:1138, jeongja:1390});
});

test('a quarterly record wins by institution ID and a later snapshot may supersede a closed facility', () => {
  const clinic = directoryFacilities([], '2026-09-30').find(row => row.name === clinicName);
  const {supplemental, ...quarterly} = clinic;
  const sameBuilding = {...quarterly, id:'another-clinic', name:'같은 건물 의원'};
  assert.deepEqual(directoryFacilities([sameBuilding], '2026-09-30'), [sameBuilding,clinic]);
  assert.deepEqual(directoryFacilities([quarterly], '2026-09-30'), [quarterly]);
  assert.deepEqual(directoryFacilities([quarterly], '2026-12-31'), [quarterly]);
  assert.deepEqual(directoryFacilities([], '2026-12-31'), []);
  assert.deepEqual(directoryFacilities([], undefined), []);
  const current = sites.find(site => site.id === 'sunae');
  assert.ok(siteClinicDirectory(current,cutoff,1500).listedFacilities.filter(row => row.id === clinic.id).length <= 1);
});

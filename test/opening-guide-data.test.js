import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const guide = await read('../src/opening-guide-data.json');
const all = [...guide.sites, ...guide.comparisonSites];

test('nine Shinbundang stations and the Daejang bus stop keep their actual source coordinates', async () => {
  const metro = await read('../public/data/clinic-metro.json');
  const context = await read('../public/data/clinic/context-public.json');
  const names = ['광교', '광교중앙', '상현', '성복', '수지구청', '동천', '미금', '정자', '판교'];
  assert.deepEqual(guide.sites.map(site => site.name), [...names.map(name => name + '역'), '판교대장동']);
  assert.deepEqual(guide.comparisonSites.map(site => site.name), ['오리역', '수내역']);
  assert.equal(new Set(all.map(site => site.id)).size, 12);
  for (const site of all.filter(site => site.anchorType === 'station')) {
    const line = guide.comparisonSites.includes(site) ? '수인분당선' : '신분당선';
    const matches = metro.stations.filter(station => station.name + '역' === site.name
      && station.lines.some(entry => entry.name === line));
    assert.equal(matches.length, 1);
    assert.deepEqual(site.coordinate, matches[0].coordinate);
    assert.deepEqual(site.lines, matches[0].lines.map(entry => entry.name));
  }
  const daejang = guide.sites.at(-1);
  assert.equal(daejang.anchorType, 'bus');
  assert.deepEqual(daejang.lines, []);
  const stop = context.points.find(point => point.id === 'bus:GGB206000656:827bdd3675');
  assert.equal(daejang.anchorName, stop.name + ' 정류장');
  assert.deepEqual(daejang.coordinate, stop.coordinate);
});

function distance(a, b) {
  const radians = Math.PI / 180;
  const dLat = (a[1] - b[1]) * radians;
  const dLng = (a[0] - b[0]) * radians;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

test('the institution list and both cumulative radii agree for every candidate', () => {
  for (const site of all) {
    let previous = 0;
    for (const point of site.nearby) {
      assert.deepEqual(Object.keys(point).sort(),
        ['name', 'kind', 'orthopedics', 'pain', 'meters', 'coordinate'].sort());
      assert.ok(point.name.trim());
      assert.ok(['koreanClinic', 'clinic'].includes(point.kind));
      assert.equal(typeof point.orthopedics, 'boolean');
      assert.equal(typeof point.pain, 'boolean');
      assert.ok(point.kind === 'koreanClinic' || point.orthopedics || point.pain);
      assert.ok(point.meters >= previous && point.meters <= 1000);
      assert.ok(Math.abs(distance(site.coordinate, point.coordinate) - point.meters) < 1.15);
      previous = point.meters;
    }
    for (const radius of [500, 1000]) {
      const listed = site.nearby.filter(point => point.meters <= radius);
      const ring = site.rings[radius];
      assert.equal(ring.korean, listed.filter(p => p.kind === 'koreanClinic').length);
      assert.equal(ring.ortho, listed.filter(p => p.orthopedics).length);
      assert.equal(ring.pain, listed.filter(p => p.pain).length);
      assert.equal(ring.both, listed.filter(p => p.orthopedics && p.pain).length);
      assert.equal(ring.musculoskeletal, ring.ortho + ring.pain - ring.both);
      assert.ok(ring.clinic >= ring.musculoskeletal + ring.departmentUnknown);
      assert.ok(ring.ortho >= ring.orthoSpecialist && ring.pain >= ring.painSpecialist);
      assert.equal(ring.shops, ring.shopMix.reduce((sum, category) => sum + category.count, 0));
      assert.equal(new Set(ring.shopMix.map(category => category.name)).size, ring.shopMix.length);
      for (const [name, count] of Object.entries(ring)) {
        if (name !== 'shopMix') {
          assert.ok(Number.isInteger(count) && count >= 0);
          assert.ok(count <= site.rings[1000][name]);
        }
      }
    }
  }
});

test('housing and demographics use the same legal-dong code for shared regions', async () => {
  const apartments = await read('../public/data/real/apartments/41.json');
  for (const site of all) {
    const region = site.region;
    assert.match(region.code, /^41\d{8}$/);
    assert.ok(region.households > 0 && region.population >= region.age65Plus);
    assert.deepEqual(region, all.find(other => other.region.code === region.code).region);
    const stock = apartments.items.filter(record => record.sourceLegalCode === region.code && record.kind === 'apartment');
    const counted = stock.filter(record => record.households != null);
    assert.equal(region.apartmentComplexes, stock.length || null);
    assert.equal(region.apartmentUnits, counted.length ? counted.reduce((total, record) => total + record.households, 0) : null);
    assert.equal(region.apartmentUnitMissing, stock.length - counted.length);
  }
  assert.ok(guide.sources.every(source => /^https:\/\//.test(source.url) && source.asOf <= guide.asOf && source.license));
  assert.deepEqual(guide.sources.map(s => s.id).sort(),
    ['hira','shops','pop-legal','households-legal','apartments','metro','bus','boundary'].sort());
});

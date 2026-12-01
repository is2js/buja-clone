import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {diagramStops, routes} from '../src/opening-guide/route-diagram.js';
import {fieldSources, sourceCaption} from '../src/opening-guide-analysis.js';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const guide = await read('../src/opening-guide-data.json');
const all = [...guide.sites, ...guide.comparisonSites];

test('출처마다 집계기간, 기준일, 참고자료의 날짜 종류를 표시한다', async () => {
  const traffic = await read('../src/opening-guide/station-traffic.json');
  const catchments = await read('../src/opening-guide/candidate-catchments.json');
  const rows = [...guide.sources,...catchments.sources,...fieldSources];
  for (const source of rows) assert.match(sourceCaption(source), /\d{4}-\d{2}-\d{2}/, source.label);
  for (const source of fieldSources) assert.ok(source.dateLabel, source.label);
  assert.equal(sourceCaption({period:traffic.period}), '승하차 집계기간 '+traffic.period.replace('~',' ~ '));
  const located = catchments.sources.find(source=>source.pointCollectedAt);
  assert.ok(sourceCaption(located).includes('위치 확인일 '+located.pointCollectedAt));
  assert.equal(sourceCaption({license:'출처표시'}),'자료 기준일 미확인 · 출처표시');
});

test('the top diagram includes every candidate once and connects only its rail corridors', () => {
  const stops=diagramStops(all);
  assert.deepEqual(stops.map(s=>s.id).sort(),all.map(s=>s.id).sort());
  const metro=routes.map(line=>line.via.filter(point=>typeof point==='string'));
  assert.deepEqual(metro[0],guide.sites.filter(site=>site.anchorType==='station').map(site=>site.id));
  assert.deepEqual(metro[1],['jukjeon','ori','migeum','jeongja','sunae','seohyeon','imae']);
  assert.deepEqual(metro[2],['pangyo','seongnam','imae']);
  assert.deepEqual(stops.filter(s=>s.bus).map(s=>s.id),['daejang']);
  assert.deepEqual(stops.filter(s=>s.gtx).map(s=>s.id),['seongnam']);
  for (const stop of stops) {
    assert.equal(metro.some(line=>line.includes(stop.id)),!stop.bus);
    assert.equal(Boolean(stop.transfer),metro.filter(line=>line.includes(stop.id)).length>1);
  }
});

test('candidate score and comparison use the same geographic catchment as the clinic map', async () => {
  const [data, summary] = await Promise.all([read('../public/data/real/apartments/catchment.json'),
    read('../src/opening-guide/candidate-catchments.json')]);
  assert.deepEqual(Object.keys(summary.sites).sort(), all.map(site => site.id).sort());
  for (const site of all) {
    for (const radius of [500, 1000, 1500]) {
      const {status, households, complexes, missingCount, source, asOf} = getApartmentCatchment(data, site.coordinate, radius);
      assert.deepEqual(summary.sites[site.id][radius], {status, households, complexCount:complexes.length, missingCount, source, asOf});
    }
  }
});

test('extended Shinbundang corridor, transfer stations and the Daejang stop use source coordinates', async () => {
  const metro = await read('../public/data/clinic-metro.json');
  const context = await read('../public/data/clinic/context-public.json');
  const names = ['광교', '광교중앙', '상현', '성복', '수지구청', '동천', '미금', '정자', '판교', '청계산입구',
    '양재시민의숲', '양재', '강남', '신논현', '논현', '신사'];
  assert.deepEqual(guide.sites.map(site => site.name), [...names.map(name => name + '역'), '판교대장동']);
  assert.deepEqual(guide.comparisonSites.map(site => site.name), ['오리역', '수내역', '서현역', '이매역', '죽전역', '성남역']);
  assert.equal(new Set(all.map(site => site.id)).size, 23);
  for (const site of all.filter(site => site.anchorType === 'station')) {
    const corridorLine = guide.comparisonSites.includes(site) ? '수인분당선' : '신분당선';
    const line = site.id === 'seongnam' ? '경강선' : corridorLine;
    const matches = metro.stations.filter(station => station.name + '역' === site.name
      && station.lines.some(entry => entry.name === line));
    assert.equal(matches.length, 1);
    assert.deepEqual(site.coordinate, matches[0].coordinate);
    const actualLines = matches[0].lines.map(entry => entry.name);
    if (site.id === 'seongnam') actualLines.push('GTX-A');
    assert.deepEqual(site.lines, [...new Set(actualLines)]);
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

test('the institution list and all three cumulative radii agree for every candidate', () => {
  const hiraDate = guide.sources.find(source => source.id === 'hira').asOf;
  const labels = {koreanClinic:['한의원'], clinic:['의원'], koreanHospital:['한방병원'],
    hospital:['병원','요양병원','정신병원','상급종합','상급종합병원','종합병원']};
  for (const site of all) {
    let previous = 0;
    for (const point of site.nearby) {
      assert.deepEqual(Object.keys(point).sort(),
        ['id', 'name', 'kind', 'orthopedics', 'pain', 'meters', 'coordinate', 'openedOn', 'typeLabel'].sort());
      assert.match(point.id, /^[0-9a-f]{20}$/);
      assert.ok(point.name.trim());
      assert.ok(labels[point.kind]?.includes(point.typeLabel));
      if (point.openedOn !== null) {
        assert.match(point.openedOn, /^\d{4}-\d{2}-\d{2}$/);
        assert.equal(new Date(point.openedOn).toISOString().slice(0,10), point.openedOn);
        assert.ok(point.openedOn <= hiraDate);
      }
      assert.equal(typeof point.orthopedics, 'boolean');
      assert.equal(typeof point.pain, 'boolean');
      if (point.kind !== 'clinic') assert.ok(!point.orthopedics && !point.pain);
      assert.ok(point.meters >= previous && point.meters <= 1500);
      assert.ok(Math.abs(distance(site.coordinate, point.coordinate) - point.meters) < 1.15);
      previous = point.meters;
    }
    for (const radius of [500, 1000, 1500]) {
      const listed = site.nearby.filter(point => point.meters <= radius);
      const ring = site.rings[radius];
      assert.equal(ring.clinic, listed.filter(p => p.kind === 'clinic').length);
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
          if (radius > 500) assert.ok(count >= site.rings[radius - 500][name]);
        }
      }
    }
  }
});

test('archived region demographics use the same legal-dong code for shared regions', async () => {
  const provinces = await Promise.all(['11', '41'].map(code => read('../public/data/real/apartments/' + code + '.json')));
  const apartments = provinces.flatMap(province => province.items);
  for (const site of all) {
    const region = site.region;
    assert.match(region.code, /^(11|41)\d{8}$/);
    assert.ok(region.households > 0 && region.population >= region.age65Plus);
    assert.deepEqual(region, all.find(other => other.region.code === region.code).region);
    const stock = apartments.filter(record => record.sourceLegalCode === region.code && record.kind === 'apartment');
    const counted = stock.filter(record => record.households != null);
    assert.equal(region.apartmentComplexes, stock.length || null);
    assert.equal(region.apartmentUnits, counted.length ? counted.reduce((total, record) => total + record.households, 0) : null);
    assert.equal(region.apartmentUnitMissing, stock.length - counted.length);
  }
  assert.ok(guide.sources.every(source => /^https:\/\//.test(source.url) && source.asOf <= guide.asOf && source.license));
  assert.deepEqual(guide.sources.map(s => s.id).sort(),
    ['hira','shops','pop-legal','households-legal','apartments','metro','bus','boundary','gtx-transfer'].sort());
});

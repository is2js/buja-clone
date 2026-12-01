import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getApartmentCatchment} from '../src/apartment-catchment.js';

const center = [127,37.35];
const north = meters => center[1] + meters / 6371008.8 * 180 / Math.PI;
const dataset = {
  version:1, sources:{sample:{label:'시험 자료',asOf:'2026-01-01'}},
  items:[
    ['a','첫 단지',center[0],north(295),100,'sample'],
    ['a','중복 행',center[0],north(295),100,'sample'],
    ['b','좌표는 있으나 세대 미상',center[0],north(499),null,'sample'],
    ['c','다음 반경에 드는 단지',center[0],north(500.3),220,'sample'],
  ],
};

test('약 500m 거리도 반올림 전 거리로 판정하고 중복 ID는 한 번만 센다', () => {
  const nearby = getApartmentCatchment(dataset,center,500);
  assert.equal(nearby.status,'partial');
  assert.deepEqual(nearby.complexes.map(row => row.id), ['a','b']);
  assert.equal(nearby.households,100);
  assert.equal(nearby.missingCount,1);
  assert.equal(getApartmentCatchment(dataset,center,300).complexes.length,1);
  assert.equal(getApartmentCatchment(dataset,center,1000).households,320);
  assert.deepEqual(getApartmentCatchment(dataset,center),getApartmentCatchment(dataset,center,1000));
});

test('누른 위치에 따라 바뀌고 미수록 지역과 세대수 결측을 0으로 환산하지 않는다', () => {
  const shifted = [center[0],north(499)];
  assert.equal(getApartmentCatchment(dataset,shifted,100).households,220);
  const one = {...dataset,items:[dataset.items[2]]};
  const result = getApartmentCatchment(one,shifted,100);
  assert.equal(result.households,null);
  assert.equal(result.missingCount,1);
  for (const [data,point] of [[dataset,[129,36]], [null,center], [dataset,[NaN,36]]]) {
    const result = getApartmentCatchment(data,point,500);
    assert.equal(result.households,null);
    assert.equal(result.status,'unavailable');
  }
});

test('공개 데이터에는 실제 출처와 단지 식별자가 있고 서울·분당 대표 지점을 조회할 수 있다', () => {
  const published = JSON.parse(readFileSync(new URL('../public/data/real/apartments/catchment.json',import.meta.url),'utf8'));
  assert.equal(new Set(published.items.map(row => row[0])).size,published.items.length);
  for (const [id,name,lon,lat,count,source] of published.items) {
    assert.ok(id && name && published.sources[source]?.url);
    assert.ok(Number.isFinite(lon) && Number.isFinite(lat));
    assert.ok(count === null || Number.isSafeInteger(count) && count > 0);
  }
  for (const point of [[127.0276,37.4979],[127.1081,37.3500]]) {
    const summary = getApartmentCatchment(published,point,1000);
    assert.ok(summary.households > 0);
    assert.ok(summary.complexes.every(apartment => apartment.distanceM <= 1000));
  }
});

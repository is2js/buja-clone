import assert from 'node:assert/strict';
import test from 'node:test';
import {gyeonggiClinicMarket} from '../src/gg-clinic-sales.js';
import snapshot from '../src/gg-clinic-sales-data.json' with {type:'json'};
import guide from '../src/opening-guide-data.json' with {type:'json'};

test('진료기관을 한 개의 공식 상권 통계에만 연결한다', () => {
  for (const [id, areaId] of Object.entries(snapshot.byProvider)) {
    const row = {id, kind:'koreanClinic'};
    const market = gyeonggiClinicMarket(row);
    assert.equal(market.name, snapshot.areas[areaId][0]);
    assert.ok(Number.isSafeInteger(market.amount) && market.amount >= 0);
    assert.ok(Number.isSafeInteger(market.transactions) && market.transactions >= 0);
    assert.equal(gyeonggiClinicMarket({...row, kind:'clinic'}), null);
  }
  assert.equal(gyeonggiClinicMarket({id:'미연결 기관', kind:'koreanClinic'}), null);
});

test('죽전역 주변 한의원에서 해당 분기 상권값이 재현된다', () => {
  const station = guide.comparisonSites.find(s => s.id === 'jukjeon');
  const clinic = station.nearby.find(r => r.name === '대지한의원');
  if (snapshot.year === 2025 && snapshot.quarter === 3) {
    assert.deepEqual(gyeonggiClinicMarket(clinic), {
      name:'대지로', type:'발달상권', amount:151190760, transactions:3576, period:'2025년 3분기',
    });
  }
});

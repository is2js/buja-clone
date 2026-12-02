import assert from 'node:assert/strict';
import test from 'node:test';
import {gyeonggiClinicMarket} from '../src/gg-clinic-sales.js';
import snapshot from '../src/gg-clinic-sales-data.json' with {type:'json'};
import guide from '../src/opening-guide-data.json' with {type:'json'};

test('진료기관을 한 개의 공식 상권 통계에만 연결한다', () => {
  for (const [id, [areaId,kind]] of Object.entries(snapshot.byProvider)) {
    const row = {id,kind};
    const market = gyeonggiClinicMarket(row);
    assert.equal(market.name, snapshot.areas[areaId][0]);
    assert.equal(market.industry,kind==='clinic'?'일반의원':'한의원');
    assert.deepEqual([market.amount, market.transactions],snapshot.areas[areaId][2][kind]);
    assert.ok(Number.isSafeInteger(market.amount) && market.amount >= 0);
    assert.ok(Number.isSafeInteger(market.transactions) && market.transactions >= 0);
    for (const other of ['koreanClinic','clinic','koreanHospital','hospital'].filter(k => k!==kind)) {
      assert.equal(gyeonggiClinicMarket({...row, kind:other}), null);
    }
  }
  assert.equal(gyeonggiClinicMarket({id:'미연결 기관', kind:'koreanClinic'}), null);
});

test('같은 대지로 상권에서도 업종에 따라 해당 분기 금액과 건수를 연결한다', () => {
  const station = guide.comparisonSites.find(s => s.id === 'jukjeon');
  if (snapshot.year === 2025 && snapshot.quarter === 3) {
    for (const [kind,industry,amount,transactions] of [
      ['clinic','일반의원',75499943,455], ['koreanClinic','한의원',151190760,3576],
    ]) {
      const markets=station.nearby.filter(r=>r.kind===kind).map(gyeonggiClinicMarket).filter(m=>m?.name==='대지로');
      assert.ok(markets.length>1);
      for (const market of markets) {
        assert.deepEqual(market,{name:'대지로',type:'발달상권',amount,transactions,industry,period:'2025년 3분기'});
      }
    }
  }
});

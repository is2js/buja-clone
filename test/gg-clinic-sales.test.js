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
    const history = snapshot.areas[areaId][2][kind];
    const latest = history[String(snapshot.year)+snapshot.quarter];
    assert.deepEqual([market.amount, market.transactions],latest ?? [null,null]);
    for (const [offset, annual] of [market.annual.latest, market.annual.previous].entries()) {
      const year = snapshot.year-offset;
      const rows = Object.entries(history).filter(([period]) => period.startsWith(String(year)));
      if (offset && !rows.length) { assert.equal(annual, null); continue; }
      const total = rows.reduce((sum,[,[amount]]) => sum+amount,0);
      assert.equal(annual.total, rows.length ? total : null);
      assert.equal(annual.monthlyAverage, rows.length ? total/(rows.length*3) : null);
      assert.deepEqual(annual.quarters, rows.map(([period])=>Number(period[4])).sort());
      assert.equal(annual.months, rows.length*3);
    }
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
        assert.equal(market.type,'발달상권');
        assert.equal(market.industry,industry);
        assert.deepEqual([market.amount, market.transactions], [amount, transactions]);
        assert.equal(market.period,'2025년 3분기');
      }
    }
  }
});

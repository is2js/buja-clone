import assert from 'node:assert/strict';
import test from 'node:test';
import {providerPedestrianContext} from '../src/clinic-trade-footfall.js';
import flows from '../src/clinic-trade-footfall-data.json' with {type:'json'};
import sales from '../src/clinic-market-sales-data.json' with {type:'json'};

test('a provider lookup uses the published trade area for that exact location', async () => {
  const at = [127.034773, 37.484972];
  const found = await providerPedestrianContext(at);
  assert.equal(found.areaName, '양재역');
  assert.equal(found.areaType, '발달상권');
  assert.match(found.period, /^20\d{2}년 [1-4]분기$/);
  assert.ok(Number.isSafeInteger(found.total) && found.total >= 0);
  assert.match(found.unit, /추정/);
  assert.match(found.sourceUrl, /OA-15568/);
  assert.equal(await providerPedestrianContext([at[1], at[0]]), null);
});

test('out-of-area and unmatched coordinates have no fabricated shop count', async () => {
  for (const point of [null, [NaN,37.5], [127.109,37.35], [126.954321,37.512345]]) {
    assert.equal(await providerPedestrianContext(point), null);
  }
});

test('Seoul estimates only the selected clinic industry in its identified area', () => {
  const observed = new Set();
  for (const [point, code] of Object.entries(flows.coordinates)) {
    const [name, type, amounts] = sales.areas[code] || [];
    const match = name===flows.areas[code][0] && type===flows.areas[code][1];
    const coordinate = point.split(',').map(Number);
    for (const [kind, industryCode, industry] of [['clinic', 'CS200006', '일반의원'], ['koreanClinic', 'CS200008', '한의원']]) {
      const history = match ? amounts[industryCode] : undefined;
      const result = providerPedestrianContext(coordinate, kind).industrySales;
      if (!history) {
        assert.equal(result, null);
      } else {
        assert.equal(result.won, history[sales.latestQuarter] ?? null);
        assert.equal(result.period, sales.period);
        assert.equal(result.industry, industry);
        assert.equal(result.url, sales.source);
        for (const [offset, record] of [result.annual.latest, result.annual.previous].entries()) {
          const year = Number(sales.latestQuarter.slice(0,4)) - offset;
          const entries = Object.entries(history).filter(([period]) => period.startsWith(String(year)));
          if (offset === 1 && !entries.length) { assert.equal(record, null); continue; }
          assert.equal(record.year, year);
          assert.equal(record.months, entries.length * 3);
          assert.deepEqual(record.quarters, entries.map(([period]) => Number(period[4])).sort());
          const sum = entries.reduce((total, [, won]) => total + won, 0);
          assert.equal(record.total, entries.length ? sum : null);
          assert.equal(record.monthlyAverage, entries.length ? sum / (entries.length * 3) : null);
        }
        observed.add(kind);
      }
    }
  }
  assert.deepEqual(observed, new Set(['clinic', 'koreanClinic']));
  for (const kind of ['hospital', 'koreanHospital', undefined]) {
    assert.equal(providerPedestrianContext([127.034773,37.484972], kind).industrySales, null);
  }
});

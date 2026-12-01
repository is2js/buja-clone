import assert from 'node:assert/strict';
import test from 'node:test';
import {providerPedestrianContext} from '../src/clinic-trade-footfall.js';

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

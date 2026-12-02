import test from 'node:test';
import assert from 'node:assert/strict';
import {annualSales} from '../src/market-annual-sales.js';

test('monthly averages count a published zero but skip unpublished quarters', () => {
  const history = {'20242': 100, '20251': 9, '20252': 12, '20253': 0, '20254': 15, '20261': 0, '20263': 60};
  const {latest, previous} = annualSales(history, 2026);
  assert.deepEqual(latest, {year:2026, quarters:[1,3], months:6, total:60, monthlyAverage:10});
  assert.deepEqual(previous, {year:2025, quarters:[1,2,3,4], months:12, total:36, monthlyAverage:3});
  const priorOnly = annualSales({'20254': 0}, 2026);
  assert.equal(priorOnly.latest.monthlyAverage, null);
  assert.equal(priorOnly.previous.monthlyAverage, 0);
  assert.equal(annualSales({'20242':100,'20261':15}, 2026).previous, null);
});

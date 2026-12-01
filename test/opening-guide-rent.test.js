import test from 'node:test';
import assert from 'node:assert/strict';
import { capacityComparison, visitsForLease } from '../src/opening-guide-rent.js';

test('converts lease quotes in ten-thousand won to contributions per visit and rounds conservatively', () => {
  const input = {rent:300, fees:45, overhead:1255, contribution:33000, days:23};
  assert.deepEqual(visitsForLease(input), {monthlyVisits:485, dailyVisits:22, occupancyVisits:105});
  for (const invalid of [{fees:NaN},{rent:-1},{contribution:0},{days:0},{days:2.5},{days:32}]) {
    assert.equal(visitsForLease({...input,...invalid}), null);
  }
});

test('compares optional daily capacity with the rounded break-even requirement', () => {
  const {dailyVisits} = visitsForLease({rent:300, fees:45, overhead:1255, contribution:33000, days:23});
  assert.match(capacityComparison(dailyVisits,30), /8회분의 진료 여력이 남/);
  assert.match(capacityComparison(dailyVisits,20), /2회분의 진료 여력이 더 필요/);
  assert.match(capacityComparison(dailyVisits,22), /0회/);
  assert.match(capacityComparison(dailyVisits,0), /22회분의 진료 여력이 더 필요/);
  for (const missing of [undefined,null]) assert.equal(capacityComparison(dailyVisits,missing),'');
  assert.equal(capacityComparison(null,20),'');
  for (const invalid of [NaN,Infinity,-1,20.5]) assert.match(capacityComparison(dailyVisits,invalid), /정수로 입력/);
});

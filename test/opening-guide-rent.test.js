import test from 'node:test';
import assert from 'node:assert/strict';
import { visitsForLease } from '../src/opening-guide-rent.js';

test('converts lease quotes in ten-thousand won to contributions per visit and rounds conservatively', () => {
  const input = {rent:300, fees:45, overhead:1255, contribution:33000, days:23};
  assert.deepEqual(visitsForLease(input), {monthlyVisits:485, dailyVisits:22, occupancyVisits:105});
  for (const invalid of [{fees:NaN},{rent:-1},{contribution:0},{days:0},{days:2.5},{days:32}]) {
    assert.equal(visitsForLease({...input,...invalid}), null);
  }
});

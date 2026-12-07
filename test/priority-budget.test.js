import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBudget} from '../src/opening-priority/budget-model.js';

const sample = {
  cash:10_000, protected:3_000, credit:2_500,
  deposit:3_000, premium:300, setup:3_800,
  rent:220, fixed:380, household:300, months:6,
};

test('reserve protects housing money and both owners’ household spending before a lease', () => {
  const result = openingBudget(sample);
  assert.equal(result.initial,71_000_000);
  assert.equal(result.monthly,9_000_000);
  assert.equal(result.upfrontBalance,24_000_000);
  assert.equal(result.withoutReceipts,-30_000_000);
  assert.equal(result.withReceipts,null);
  assert.equal(openingBudget({...sample,contribution:600}).withReceipts,6_000_000);
});

test('a surplus credit line cannot fund household bills, strong receipts cannot fund day-one costs', () => {
  const limit = openingBudget({...sample,cash:3000,credit:9000,fixed:0,rent:0,contribution:0});
  assert.equal(limit.upfrontBalance,0);
  assert.equal(limit.withoutReceipts,-18_000_000);
  assert.equal(limit.withReceipts,limit.withoutReceipts);
  assert.equal(openingBudget({...sample,cash:5000,contribution:5000}).withReceipts,-26_000_000);
});

test('unknown or invalid amounts do not become zero; explicitly zero and decimal quotes are usable', () => {
  for (const value of ['',undefined,null,'  ','1,5','내용',-5,Infinity]) {
    assert.equal(openingBudget({...sample,premium:value}).withoutReceipts,null);
  }
  for (const months of [0,-5,25,'',null,1.5]) assert.equal(openingBudget({...sample,months}).withoutReceipts,null);
  assert.equal(openingBudget({...sample,deposit:'3,000.1',premium:0}).initial,68_001_000);
  assert.equal(openingBudget({rent:0,fixed:0,household:0}).monthly,0);
});

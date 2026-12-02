import assert from 'node:assert/strict';
import test from 'node:test';
import {describeSalesYear} from '../src/clinic-sales-display.js';

const fullYear = {months:12, quarters:[1,2,3,4]};
const partYear = {months:6, quarters:[1,3]};

test('won display cuts below ten million without rounding up or displaying a small positive value as zero', () => {
  const examples = [[0,'0원'],[9_999_999.99,'1천만 원 미만'],[10_000_000,'1천만 원'],
    [99_999_999,'9천만 원'],[100_000_000,'1억 원'],[129_999_999.9,'1억 2천만 원']];
  for (const [monthlyAverage, expected] of examples) {
    const result = describeSalesYear(2025, {...fullYear, monthlyAverage}, true);
    assert.equal(result.value, expected);
    assert.equal(result.label, '2025년 월평균');
    assert.match(result.coverage, /12개월/);
  }
});

test('comparison retains observed quarters and raw source units, and distinguishes missing from zero', () => {
  const result = describeSalesYear(2026, {...partYear, monthlyAverage:125_555.5}, false);
  assert.equal(result.label,'2026년 공개분 월평균');
  assert.equal(result.coverage,'1·3분기 · 6개월');
  assert.equal(result.value,'125,555.5 (단위 미기재)');
  for (const missing of [null, {quarters:[], months:0, monthlyAverage:null}]) {
    assert.equal(describeSalesYear(2025, missing, true).value, '자료 없음');
    assert.equal(describeSalesYear(2025, missing, true).measured, false);
  }
});

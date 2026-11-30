import test from 'node:test';
import assert from 'node:assert/strict';
import { facilityFreshness, clinicPermitGuide } from '../src/clinic-freshness.js';

test('publication age advances at midnight in Korea on every browser timezone', () => {
  const source = { asOf: '2026-09-30' };
  assert.equal(facilityFreshness(source, new Date('2026-11-30T14:59:59Z')).ageDays, 61);
  assert.equal(facilityFreshness(source, new Date('2026-11-30T15:00:00Z')).ageDays, 62);
  assert.match(facilityFreshness(source, new Date('2026-09-29T15:00:00Z')).label, /당일 자료/);
});

test('missing, invalid, unknown and future dates are never labeled recent', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  for (const value of [null, '2026-02-31', '2026년 2분기', '2026-12-02']) {
    assert.equal(facilityFreshness({asOf: value}, now).ageDays, null);
  }
  assert.equal(facilityFreshness(null, now).asOf, null);
});

test('the permit link follows the chosen medical facility grade', () => {
  for (const kind of ['koreanClinic', 'clinic']) assert.match(clinicPermitGuide(kind).url, /14600000065$/);
  for (const kind of ['hospital', 'koreanHospital']) assert.match(clinicPermitGuide(kind).url, /14600000063$/);
  assert.equal(clinicPermitGuide('pharmacy'), null);
});

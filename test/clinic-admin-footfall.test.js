import test from 'node:test';
import assert from 'node:assert/strict';
import {providerAdminContext} from '../src/clinic-admin-footfall.js';

test('eligible Seoul facility uses its dong estimate and official reporting bands', async () => {
  const stats=await providerAdminContext([127.027722,37.496692]);
  assert.equal(stats.granularity,'admin');
  assert.match(stats.areaName,/서울특별시 서초구 서초2동/);
  assert.match(stats.period,/분기/);
  assert.equal(stats.bands.length,6);
  assert.ok(Number.isFinite(stats.total));
});

test('Gyeonggi repeated observations keep their wider scope even when the current dong has no source row', async () => {
  const normal=await providerAdminContext([127.108331,37.350748]);
  const noDongRow=await providerAdminContext([127.112299,37.327045]);
  for (const area of [normal,noDongRow]) {
    assert.equal(area.granularity,'repeated-district');
    assert.equal(area.bands.length,10);
    assert.match(area.bands[0].label,/TZ01/);
    assert.ok(!area.areaName.endsWith('동'));
  }
  assert.match(normal.adminName,/성남시 분당구 금곡동/);
  assert.equal(noDongRow.areaName,'경기도 용인시 수지구');
  assert.match(noDongRow.adminName,/죽전3동/);
  assert.match(noDongRow.note,/해당 동의 원천 행이 없습니다/);
});

test('unknown position, incompatible declared membership or invalid coordinate cannot inherit a nearby district', async () => {
  assert.equal(await providerAdminContext([127.108331,37.350748],'0000000000'),null);
  assert.equal(await providerAdminContext([127.1083311,37.350748]),null);
  assert.equal(await providerAdminContext([0,0]),null);
  assert.equal(await providerAdminContext(null),null);
});

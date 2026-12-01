import assert from 'node:assert/strict';
import test from 'node:test';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import snapshot from '../src/opening-guide/staffing-rings.json' with {type:'json'};
import {providerStaffing} from '../src/clinic-staffing.js';

test('facility headcounts are joined by the institution ID and count the applicable profession', () => {
  const migeum = guide.sites.find(s=>s.id==='migeum');
  const place = migeum.nearby.find(p=>p.name==='분당우리집한의원');
  const report = providerStaffing(place);
  assert.match(report.asOf,/^20\d{2}-\d{2}-\d{2}$/);
  assert.match(report.sourceUrl,/15051059/);
  assert.equal(report.rows[0].label,'한의사');
  assert.ok(Number.isSafeInteger(report.rows[0].count));
  assert.equal(providerStaffing({...place,id:undefined}),null);
  assert.equal(providerStaffing({...place,id:'same-coordinates-different-provider'}),null);
  assert.equal(providerStaffing({...place,kind:'pharmacy'}),null);
});

test('every station ring reproduces the facility coverage and unrepeated reported staff sum', () => {
  const all=[...guide.sites,...guide.comparisonSites];
  assert.deepEqual(Object.keys(snapshot.sites).sort(),all.map(s=>s.id).sort());
  for (const site of all) for (const radius of [500,1000,1500]) for (const group of ['korean','western']) {
    const inside=site.nearby.filter(p=>p.meters<=radius && (group==='korean'
      ? p.kind==='koreanClinic' : p.kind==='clinic' && (p.orthopedics || p.pain)));
    assert.equal(new Set(inside.map(p=>p.id)).size,inside.length);
    const reports=inside.map(providerStaffing);
    assert.ok(reports.every(r=>r && r.asOf===snapshot.asOf));
    const counts=reports.map(r=>r.rows[0].count).filter(n=>n!==null);
    assert.deepEqual(snapshot.sites[site.id][radius][group],{
      facilities:inside.length,known:counts.length,
      practitioners:counts.length || !inside.length ? counts.reduce((n,v)=>n+v,0) : null,
    });
  }
});

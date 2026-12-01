import test from 'node:test';
import assert from 'node:assert/strict';
import {rankOpeningSites} from '../src/opening-guide/ranking.js';

const fixture = {
  id:'a', name:'가역', region:{name:'예시동', households:10000},
  rings:{
    500:{korean:4, musculoskeletal:6, departmentUnknown:0, shops:400},
    1000:{korean:16, musculoskeletal:24, departmentUnknown:0, shops:1600},
  },
};

test('the displayed component scores reconstruct the rank and use area-adjusted reference values', () => {
  const [korean] = rankOpeningSites([fixture], 'korean', 500);
  const [western] = rankOpeningSites([fixture], 'western', 500);
  assert.deepEqual(korean.components.map(c => c.points), [23, 8, 10, 10]);
  assert.equal(korean.score, 51);
  assert.equal(korean.score, rankOpeningSites([fixture], 'korean', 1000)[0].score);
  assert.deepEqual(western.components.map(c => c.value), [6, 4, 10000, 400]);
  assert.deepEqual(western.components.map(c => c.points), [18, 9, 10, 10]);
});

test('known zero counts are distinct from missing coverage, including incomplete specialty records', () => {
  const lowSupply = {...fixture, region:{households:30000}, rings:{500:{korean:0, musculoskeletal:0, departmentUnknown:0, shops:10000}}};
  assert.equal(rankOpeningSites([lowSupply])[0].score, 100);
  for (const site of [
    {...fixture, region:{households:null}},
    {...fixture, rings:{500:{...fixture.rings[500], korean:null}}},
    {...fixture, rings:{500:{...fixture.rings[500], departmentUnknown:1}}},
    {...fixture, rings:{}},
  ]) {
    const [result] = rankOpeningSites([site]);
    assert.equal(result.rank, null);
    assert.equal(result.score, null);
    assert.ok(result.missing.length);
    assert.ok(result.components.some(c => c.points === null));
  }
});

test('ties have the same competition rank, incomplete sites follow qualified sites and inputs stay in source order', () => {
  const input = [
    {...fixture,id:'x',name:'미확인',region:{}},
    {...fixture,id:'b',name:'나역'},
    {...fixture,id:'c',name:'다역',region:{households:5000}},
    fixture,
  ];
  const ranked = rankOpeningSites(input);
  assert.deepEqual(ranked.map(r => [r.siteId,r.rank,r.tied]), [['a',1,true], ['b',1,true], ['c',3,false], ['x',null,false]]);
  assert.deepEqual(input.map(s => s.id),['x','b','c','a']);
  assert.equal(rankOpeningSites([fixture])[0].score, ranked[0].score);
});

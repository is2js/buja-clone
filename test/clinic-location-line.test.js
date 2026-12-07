import test from 'node:test';
import assert from 'node:assert/strict';
import {makeStudyScope} from '../src/clinic-location-study/line-scope.js';
import {compareAnchors} from '../src/clinic-location-study/pattern-model.js';
import {study} from '../src/clinic-location-study/evidence.js';

test('transfer stations share clinics while the active line supplies the distance and map anchor',()=>{
  const scope=makeStudyScope(study.anchors,study.clinics);
  for (const id of ['migeum','jeongja']) {
    assert.equal(scope.preferredTrack(id),'shin');
    assert.deepEqual(scope.rows('shin',id,1000),scope.rows('suin',id,1000));
  }
  assert.equal(scope.preferredTrack('seohyeon'),'suin');
  assert.equal(scope.preferredTrack('daejang'),'daejang');
  for (const [track,label] of [['shin','신분당선'],['suin','수인분당선']]) {
    const anchors=study.anchors.filter(a=>a.lines.includes(label));
    const eligible=new Set(anchors.map(a=>a.id));
    const scopeRows=scope.rows(track,'all',1000);
    assert.equal(new Set(scopeRows.map(c=>c.id)).size,scopeRows.length);
    for(const c of scopeRows) assert.equal(scope.match(c,track).meters,
      Math.min(...c.anchors.filter(a=>eligible.has(a.id)).map(a=>a.meters)));
    assert.equal(compareAnchors(study.clinics,anchors).reduce((n,a)=>n+a.count,0),scopeRows.length);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {nearestObservedStation} from '../src/opening-guide/station-ridership.js';
import snapshot from '../src/opening-guide/station-traffic.json' with {type:'json'};
import guide from '../src/opening-guide-data.json' with {type:'json'};

test('공식 역 좌표는 후보지 기준점과 일치하고, 의료기관 좌표에서 가까운 관측 역만 찾는다', () => {
  for (const site of [...guide.sites, ...guide.comparisonSites]) {
    const record = snapshot.sites[site.id];
    assert.deepEqual(record.coordinate, site.coordinate);
    assert.equal(record.name, site.name);
    if (site.anchorType === 'bus') continue;
    const closest = nearestObservedStation(site.coordinate, snapshot);
    assert.equal(closest.name, site.name);
    assert.equal(closest.meters, 0);
    assert.equal(closest.period, snapshot.period);
    assert.deepEqual(closest.lines, record.lines);
  }
});

test('기관 간 기준 후보가 같아도 다른 역을 택하며, 결측·범위 밖·버스는 건너뛴다', () => {
  const station = {status:'available', name:'A역', coordinate:[127,37], dailyEvents:0, lines:[]};
  const dataset = {sites:{
    a: station,
    b:{...station, name:'B역', coordinate:[127.012,37], dailyEvents:500},
    c:{...station, name:'버스', coordinate:[127.011,37], status:'not-applicable'},
    d:{...station, name:'결측', coordinate:[127.011,37], dailyEvents:null},
  }, sources:[], period:'공통 관측 기간'};
  assert.equal(nearestObservedStation([127.002,37],dataset).name,'A역');
  const nearest = nearestObservedStation([127.011,37],dataset);
  assert.equal(nearest.name,'B역');
  assert.ok(nearest.meters > 80 && nearest.meters < 100);
  assert.equal(nearestObservedStation([127,37.010],dataset),null);
  assert.equal(nearestObservedStation(null,dataset),null);
});

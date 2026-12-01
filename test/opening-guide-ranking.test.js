import test from 'node:test';
import assert from 'node:assert/strict';
import {rankOpeningSites, rankLabel, scoreLabel, partLabel, reportedRevenue} from '../src/opening-guide/ranking.js';
import {readFileSync} from 'node:fs';
import {stationTrafficFor} from '../src/opening-guide/station-ridership.js';

const rankStations = (sites,practice,radius=500) => rankOpeningSites(sites,practice,radius,'station');

const fixture = {
  id:'a', name:'가역', region:{name:'예시동', households:10000},
  staffing:{asOf:'2026-09-30',sourceUrl:'https://www.data.go.kr/data/15051059/fileData.do',
    500:{korean:{facilities:4,known:4,practitioners:4}},1000:{korean:{facilities:16,known:16,practitioners:16}},
    1500:{korean:{facilities:36,known:36,practitioners:36}}},
  traffic:{status:'available',dailyEvents:25000,period:'일평균 집계 기간',lines:[{name:'예시선'}],missingLines:[]},
  housing:{500:{status:'available', households:1500, missingCount:0}, 1000:{status:'available', households:6000, missingCount:0},
    1500:{status:'available', households:13500, missingCount:0}},
  rings:{
    500:{korean:4, musculoskeletal:6, departmentUnknown:0, shops:400},
    1000:{korean:16, musculoskeletal:24, departmentUnknown:0, shops:1600},
    1500:{korean:36, musculoskeletal:54, departmentUnknown:0, shops:3600},
  },
};

test('the displayed component scores reconstruct the rank and use area-adjusted reference values', () => {
  const [korean] = rankStations([fixture], 'korean', 500);
  const [western] = rankStations([fixture], 'western', 500);
  assert.deepEqual(korean.components.map(c => c.points), [23, 8, 10, 5, 5]);
  assert.equal(korean.score, 51);
  assert.equal(korean.score, rankStations([fixture], 'korean', 1000)[0].score);
  const [broad] = rankStations([fixture],'korean',1500);
  assert.equal(broad.radius,1500);
  assert.deepEqual(broad.components.map(c=>c.points),korean.components.map(c=>c.points));
  assert.match(broad.components[0].raw,/1\.5km 안 한의원 36곳/);
  assert.match(broad.components[3].formula,/7,200곳/);
  assert.match(broad.components[2].formula,/27,000세대/);
  const [missing] = rankOpeningSites([{...fixture,rings:{500:fixture.rings[500],1000:fixture.rings[1000]}}],'korean',1500);
  assert.equal(missing.rank,null);
  assert.deepEqual(western.components.map(c => c.value), [6, 4, 1500, 400, 25000]);
  assert.deepEqual(western.components.map(c => c.points), [18, 9, 10, 5, 5]);
});

test('known zero counts are distinct from missing coverage, including incomplete specialty records', () => {
  const lowSupply = {...fixture, staffing:{500:{korean:{facilities:0,known:0,practitioners:0}}},
    traffic:{...fixture.traffic,dailyEvents:88000}, housing:{500:{status:'available',households:3000,missingCount:0}}, rings:{500:{korean:0, musculoskeletal:0, departmentUnknown:0, shops:10000}}};
  assert.equal(rankStations([lowSupply])[0].score, 100);
  for (const site of [
    {...fixture, rings:{500:{...fixture.rings[500], korean:null}}},
    {...fixture, rings:{500:{...fixture.rings[500], departmentUnknown:1}}},
    {...fixture, rings:{}},
  ]) {
    const [result] = rankStations([site]);
    assert.equal(result.rank, null);
    assert.equal(result.score, null);
    assert.ok(result.missing.length);
    assert.ok(result.components.some(c => c.points === null));
  }
});

test('reported staffing replaces the count-only Korean clinic measure in both modes without a separate bonus', () => {
  const higherCapacity = {...fixture,id:'staffed',staffing:{...fixture.staffing,500:{korean:{facilities:4,known:4,practitioners:12}}}};
  const [first,second] = rankStations([higherCapacity,fixture],'korean');
  assert.equal(first.siteId,'a');
  assert.deepEqual([first.components[0].points,second.components[0].points],[23,15]);
  assert.equal(second.components[0].value,8);
  assert.match(second.components[0].raw,/한의원 4곳.*신고 한의사 12명.*비교값 8.*2026-09-30/);
  assert.match(second.components[0].sources[0].url,/15051059/);
  const [western] = rankStations([higherCapacity],'western');
  assert.equal(western.components[0].value,6);
  assert.equal(western.components[1].value,8);
  assert.equal(western.components.reduce((sum,c)=>sum+c.max,0),100);
  assert.match(reportedRevenue.label,/미산정/);
  assert.match(reportedRevenue.url,/law\.go\.kr/);
});

test('staff coverage must agree with the ring before its competition points can be scored', () => {
  for (const korean of [
    undefined, {facilities:4,known:2,practitioners:3},
    {facilities:3,known:3,practitioners:3}, {facilities:4,known:4,practitioners:null},
  ]) {
    const [row]=rankStations([{...fixture,staffing:{500:{korean}}}]);
    assert.equal(row.rank,null);
    assert.equal(row.components[0].points,null);
    assert.equal(row.lowerBoundScore,null);
  }
  const [zero]=rankStations([{...fixture,staffing:{500:{korean:{facilities:4,known:4,practitioners:0}}}}]);
  assert.equal(zero.components[0].value,2);
  assert.match(zero.components[0].raw,/신고 한의사 0명/);
  const [stale]=rankStations([{...fixture,staffing:{...fixture.staffing,facilityAsOf:'2026-12-31'}}]);
  assert.equal(stale.rank,null);
  assert.match(stale.components[0].raw,/기준일 불일치/);
});

test('station events affect comparable rankings and preserve the same traffic component at all three radii', () => {
  const busy = {...fixture,id:'busy',traffic:{...fixture.traffic,dailyEvents:100000}};
  const quiet = {...fixture,id:'quiet',traffic:{...fixture.traffic,dailyEvents:0}};
  for(const radius of [500,1000,1500]) {
    const [first,second] = rankStations([quiet,busy],'western',radius);
    assert.deepEqual([first.siteId,first.rank,first.score-second.score,second.rank],['busy',1,10,2]);
    const part = first.components.find(c=>c.id==='traffic');
    assert.equal(part.points,10);
    assert.match(part.raw,/100,000건/);
    assert.match(part.raw,/예시선/);
  }
});

test('partial, missing and bus-only traffic never qualify for station ranking; only observed components form a provisional total', () => {
  const partial={...fixture,id:'part',housing:{500:{status:'partial',households:1500,missingCount:1}},
    traffic:{...fixture.traffic,status:'partial',missingLines:['누락선']}};
  const missing={...partial,id:'none',traffic:null};
  const bus={...partial,id:'bus',traffic:{status:'not-applicable',lines:[],missingLines:[]}};
  const ranked=rankStations([partial,missing,bus]);
  for(const row of ranked) {
    assert.equal(row.rank,null);assert.equal(row.score,null);assert.equal(row.medicalAndShops,36);
    const part=row.components.find(c=>c.id==='traffic');
    assert.equal(part.points,null);
    if(row.siteId==='part'){
      assert.match(part.raw,/미확인 누락선/);
      assert.equal(part.observedPoints,5);assert.equal(row.lowerBoundScore,51);
    } else assert.equal(row.lowerBoundScore,null);
  }
  const joined=stationTrafficFor({id:'test'},{
    period:'공통 기간', sources:[{id:'sourceA',url:'https://example.com'}],
    sites:{test:{status:'available',dailyEvents:50,lines:[{sourceId:'sourceA',name:'예시선',dailyEvents:50}],missingLines:[]}}
  });
  assert.equal(joined.period,'공통 기간');assert.equal(joined.sources[0].id,'sourceA');
});

test('ties have the same competition rank, incomplete sites follow qualified sites and inputs stay in source order', () => {
  const input = [
    {...fixture,id:'x',name:'미확인',housing:{}},
    {...fixture,id:'b',name:'나역'},
    {...fixture,id:'c',name:'다역',housing:{500:{status:'available',households:750,missingCount:0}}},
    fixture,
  ];
  const ranked = rankStations(input);
  assert.deepEqual(ranked.map(r => [r.siteId,r.rank,r.tied]), [['a',1,true], ['b',1,true], ['c',3,false], ['x',null,false]]);
  assert.deepEqual(input.map(s => s.id),['x','b','c','a']);
  assert.equal(rankStations([fixture])[0].score, ranked[0].score);
});

test('partial observations give a 100-point lower bound but never an advantage in the common 80-point ranking', () => {
  const partial = {...fixture,housing:{500:{status:'partial', households:1500, missingCount:1}}};
  const absent = {...fixture,id:'b',name:'나역',housing:{500:{status:'unavailable',households:null}}};
  const [a,b] = rankStations([partial,absent]);
  assert.deepEqual([a.rank,a.score,a.maxScore,a.lowerBoundScore], [1,41,80,51]);
  assert.deepEqual([b.rank,b.score,b.maxScore,b.lowerBoundScore], [1,41,80,null]);
  assert.equal(rankLabel(a),'참고 공동 1위');
  assert.equal(scoreLabel(a),'41 / 80');
  assert.match(partLabel(a.components[2]),/확인분 10/);
  assert.match(partLabel(b.components[2]),/참고 자료 없음/);
  assert.equal(b.components[2].value,null);
  assert.equal(rankStations([{...partial,region:{households:999999}}])[0].lowerBoundScore,51);
  const [complete, held] = rankStations([fixture,{...partial,id:'b'}]);
  assert.deepEqual([complete.score,complete.maxScore,held.rank,held.lowerBoundScore], [51,100,null,51]);
  const mixedCoverage=rankStations([partial,{...fixture,id:'no-rail',traffic:null}]);
  assert.deepEqual(mixedCoverage.map(row=>[row.rank,row.maxScore]),[[1,80],[null,80]]);
});

test('the integrated table uses the same three published components for stations and bus anchors', () => {
  const bus={...fixture,id:'bus',anchorType:'bus',housing:{},traffic:{status:'not-applicable'}};
  const incomplete={...fixture,id:'unknown',rings:{500:{...fixture.rings[500],departmentUnknown:1}}};
  assert.equal(rankOpeningSites([fixture])[0].radius,1000);
  const rows=rankOpeningSites([fixture,bus,incomplete],'korean',500);
  for(const row of rows.filter(row=>row.siteId!=='unknown')){
    assert.equal(row.basis,'integrated');
    assert.deepEqual([row.rank,row.score,row.maxScore,row.tied],[1,36,70,true]);
    assert.equal(rankLabel(row),'공동 1위');
    assert.deepEqual(row.missing,[]);
    assert.deepEqual(row.components.filter(p=>p.included).map(p=>p.id),['direct','adjacent','shops']);
  }
  const station=rows.find(row=>row.siteId==='a');
  assert.match(partLabel(station.components.find(p=>p.id==='traffic')),/^참고 · 5/);
  const traffic=rows.find(row=>row.siteId==='bus').components.find(p=>p.id==='traffic');
  assert.equal(traffic.points,null);
  assert.equal(partLabel(traffic),'적용 외');
  const held=rows.find(row=>row.siteId==='unknown');
  assert.deepEqual([held.rank,held.score],[null,null]);
  assert.deepEqual(held.missing,[held.components[1].label]);
  assert.throws(()=>rankOpeningSites([fixture],'korean',500,'typo'),RangeError);
  // An unrelated station record on a bus anchor must never count as its rail traffic.
  const [stationOnly]=rankStations([{...bus,traffic:fixture.traffic}]);
  assert.equal(stationOnly.rank,null);
});

test('Pangyo Daejang-dong participates in both practice rankings at all three published radii', () => {
  const read=file=>JSON.parse(readFileSync(new URL('../src/'+file+'.json',import.meta.url),'utf8'));
  const guide=read('opening-guide-data');
  const housing=read('opening-guide/candidate-catchments');
  const rail=read('opening-guide/station-traffic');
  const staff=read('opening-guide/staffing-rings');
  const facilityAsOf=guide.sources.find(s=>s.id==='hira').asOf;
  const sites=[...guide.sites,...guide.comparisonSites].map(site=>({...site,
    housing:housing.sites[site.id],traffic:stationTrafficFor(site,rail),
    staffing:{...staff.sites[site.id],asOf:staff.asOf,facilityAsOf}
  }));
  const cases=[['korean',500,42,5,true,22],['korean',1000,52,3,false,20],['korean',1500,57,1,true,19],
    ['western',500,37,9,false,22],['western',1000,50,4,false,20],['western',1500,55,2,false,19]];
  for(const [practice,radius,score,place,tied,qualified] of cases){
    const all=rankOpeningSites(sites,practice,radius,'integrated');
    const row=all.find(r=>r.siteId==='daejang');
    assert.equal(all.filter(r=>r.rank!=null).length,qualified);
    assert.deepEqual([row.score,row.maxScore,row.rank,row.tied],[score,70,place,tied]);
    assert.equal(row.score,row.components.filter(p=>p.included).reduce((sum,p)=>sum+p.points,0));
    assert.equal(row.components.find(p=>p.id==='traffic').value,null);
    const stations=rankStations(sites,practice,radius);
    assert.equal(stations.filter(r=>r.rank!=null).length,qualified-1);
    assert.equal(stations.find(r=>r.siteId==='daejang').rank,null);
  }
});

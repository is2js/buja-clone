import test from 'node:test';
import assert from 'node:assert/strict';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import housing from '../src/opening-guide/candidate-catchments.json' with {type:'json'};
import {practicalChecks} from '../src/opening-guide/practical-review.js';

const daejang={...guide.sites.find(site=>site.id==='daejang'),housing:housing.sites.daejang};
const dates=Object.fromEntries(guide.sources.map(source=>[source.id,source.asOf]));
const find=(rows,id)=>rows.find(row=>row.id===id);

test('the demand card separates ring households and their date from legal-dong residents and their date',()=>{
  const small=practicalChecks(daejang,'korean',500,dates);
  const wide=practicalChecks(daejang,'korean',1000,dates);
  assert.match(find(small,'demand').summary,/500m.*1,652세대.*부분 집계.*2026-08-31/);
  assert.match(find(wide,'demand').summary,/1km.*2,783세대/);
  assert.equal(find(small,'demand').body,find(wide,'demand').body);
  assert.match(find(small,'demand').body,/법정동 대장동 전체.*17,955명.*1,670명.*9.3%.*2026-10-31/);
  assert.match(find(small,'access').summary,/판교대장초·중학교 정류장/);
  assert.deepEqual(small.map(row=>row.target),['market-context','nearby-institutions','first-walk-route','lease-break-even','site-premises']);
  assert.ok(small.every(row=>row.title && row.summary && row.body && row.action));
});

test('the comparison institution follows the practice and lies inside the selected ring',()=>{
  const korean=find(practicalChecks(daejang,'korean',500,dates),'competition').summary;
  const western=find(practicalChecks(daejang,'western',500,dates),'competition').summary;
  assert.match(korean,/한의원 2곳.*경희새몸한의원 직선 261m/);
  assert.match(western,/정형·통증 신고 의원 4곳.*서울용마취통증의학과의원 직선 433m/);
  const outside={...daejang,nearby:daejang.nearby.filter(row=>row.meters>500)};
  assert.equal(find(practicalChecks(outside,'korean',500,dates),'competition').summary,'500m 안 한의원 2곳');
});

test('zero clinics, incomplete specialty linkage and missing age or apartment data keep distinct descriptions',()=>{
  const site={name:'예시역',region:{name:'예시동',population:0,age65Plus:0},
    rings:{500:{korean:0,musculoskeletal:0,departmentUnknown:1}}};
  const korean=practicalChecks(site,'korean',500);
  assert.match(find(korean,'access').summary,/예시역 출구/);
  assert.equal(find(korean,'competition').summary,'500m 안 한의원 0곳');
  assert.match(find(practicalChecks(site,'western',500),'competition').summary,/확인분 0곳.*과목 연결 미확인/);
  assert.match(find(practicalChecks(site,'korean',1000),'competition').summary,/기관 수 미확인/);
  assert.match(find(korean,'demand').summary,/자료 없음/);
  assert.match(find(korean,'demand').body,/비율은 미확인/);
  const validZero=practicalChecks({...site,region:{population:45,age65Plus:0}},'korean',500);
  assert.match(find(validZero,'demand').body,/0명\(0%, 기준일 미상\)/);
  assert.doesNotMatch(JSON.stringify(korean),/undefined|NaN|Infinity/);
});

test('hospital context counts only geolocated institutions listed inside the ring and distinguishes missing input',()=>{
  const site=guide.sites.find(site=>site.id==='seongbok');
  const competition=(site,practice,radius)=>find(practicalChecks(site,practice,radius,dates),'competition').body;
  assert.match(competition(site,'korean',500),/한방병원 좌표 확인분은 0곳/);
  assert.match(competition(site,'korean',1000),/한방병원 좌표 확인분은 1곳/);
  assert.match(competition(site,'western',500),/의과 병원급.*좌표 확인분은 1곳.*용인수지병원/);
  assert.match(competition({...site,nearby:null},'western',500),/위치는 미확인/);
});

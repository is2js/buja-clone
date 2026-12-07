import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {compareOffers,readOffer,reviewAreas} from '../src/opening-priority/rental-comparison.js';

const day='2026-12-07';
const sites=reviewAreas.map(id=>({id,name:id,coordinate:[127.1,37.3]}));
const good={id:'a',checkedOn:day,status:'advertised',geoKind:'building',coordinate:sites[0].coordinate,
  aboveGround:true,netM2:100,deposit:3000,rent:190,fee:20,clinicEvidence:'first',broker:'담당 사무소',phone:'031-000-0000'};
function compare(entries) {
  return compareOffers(sites,entries.map((items,i)=>({siteId:sites[i].id,items})),day);
}
test('지역당 대표 호실 하나를 뽑고 전화 순위와 비용 순위를 구분한다',()=>{
  const result=compare([[{...good,fee:0,clinicEvidence:'other'},good],[{...good,id:'b',rent:175,deposit:5000}],[],[]]);
  assert.equal(result[0].cheapestPrice.monthly,190);
  assert.equal(result[0].firstCall.monthly,210);
  assert.equal(result[0].priceRank,1);
  assert.equal(result[0].callRank,2);
  assert.equal(result[1].callRank,1);
  assert.equal(result[2].callRank,null);
});
test('관리비 미확인, 지상·면적·반경 불일치, 종료·재확인·미래 광고는 순위에서 뺀다',()=>{
  for(const change of [{fee:null},{aboveGround:false},{netM2:69},{coordinate:null},{coordinate:[127.2,37.4]},
    {status:'closed'},{status:'historical'},{comparisonHold:'관리비 충돌'},{checkedOn:'2026-11-06'},{advertisedOn:'2026-12-08'}]) {
    assert.equal(readOffer({...good,...change},sites[0],day).priceComparable,false);
  }
  assert.equal(readOffer({...good,fee:null},sites[0],day).monthly,null);
  assert.equal(readOffer({...good,phone:null},sites[0],day).callReady,false);
});
test('지역 월 부담과 보증금이 같으면 공동 순위로 표시한다',()=>{
  const result=compare([[good],[{...good,id:'b'}],[{...good,id:'c',deposit:4000}],[]]);
  assert.deepEqual(result.map(r=>r.callRank),[1,1,3,null]);
});
test('보증금 상한을 넘는 광고는 순위에서만 제외하고 매물 카드에는 남긴다',()=>{
  const files=sites.map(s=>({siteId:s.id,items:[{...good,deposit:4000}]}));
  const limited=compareOffers(sites,files,day,3000);
  assert.ok(limited.every(g=>g.callRank===null && g.priceRank===null && g.items.length===1));
});
test('네 지역에 원문, 비용 단위, 위치와 연락 출처가 있는 개별 광고를 수록한다',()=>{
  const ids=new Set(), urls=new Set();
  for(const id of reviewAreas) {
    const path=new URL('../src/opening-priority/listings/'+id+'.json',import.meta.url);
    const group=JSON.parse(readFileSync(path,'utf8'));
    assert.equal(group.siteId,id);
    assert.ok(group.items.length>0);
    for(const row of group.items) {
      assert.ok(!ids.has(row.id) && !urls.has(row.url),row.id);
      ids.add(row.id);urls.add(row.url);
      assert.equal(new URL(row.url).protocol,'https:');
      assert.match(row.checkedOn,/^\d{4}-\d\d-\d\d$/);
      assert.ok(['advertised','closed','historical'].includes(row.status));
      if(row.phone)assert.ok(row.broker && row.phoneUrl);
      if(row.geoKind!=='none')assert.ok(row.geoSource && row.coordinate?.length===2);
      for(const key of ['rent','fee','deposit','premium'])assert.ok(row[key]===null || Number.isFinite(row[key]) && row[key]>=0);
    }
  }
});

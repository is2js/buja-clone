import test from 'node:test';
import assert from 'node:assert/strict';
import {companionBrief,tourNeighbors} from '../src/opening-guide/companion-tour.js';
import {providerPedestrianContext} from '../src/clinic-trade-footfall.js';
import sales from '../src/clinic-market-sales-data.json' with {type:'json'};

test('companion navigation follows the displayed rank order including ties and skips unranked sites',()=>{
  const ranks=[{siteId:'a',rank:1},{siteId:'b',rank:2},{siteId:'c',rank:2},{siteId:'z',rank:null}];
  assert.equal(tourNeighbors(ranks,'b').next.siteId,'c');
  assert.equal(tourNeighbors(ranks,'c').previous.siteId,'b');
  assert.ok(!tourNeighbors(ranks,'c').next);
  assert.deepEqual(tourNeighbors(ranks,'z'),{first:ranks[0],previous:null,next:null});
});

test('the tour distinguishes zero clinic staff from an incomplete staffing report',()=>{
  const site={id:'jukjeon',name:'죽전역',rings:{500:{korean:0},1000:{korean:12}},
    staffing:{500:{korean:{facilities:0,known:0,practitioners:0}},1000:{korean:{facilities:12,known:8,practitioners:9}}}};
  const inner=companionBrief(site,500,'korean',{rank:1,maxScore:80},{rank:8,tied:true,maxScore:80},21);
  assert.match(inner.opening,/21곳 중 참고 1위/);
  assert.match(inner.qualifications,/80점 순위에서 제외.*1km.*공동 8위/);
  assert.match(inner.opening,/한의사는 0명/);
  assert.match(inner.opinion,/백화점/);
  assert.doesNotMatch(companionBrief(site,1000,'korean',null).opening,/한의사는 9명/);
});

test('a Seoul clinic inherits the estimate for its identified commercial area and period',()=>{
  const area=providerPedestrianContext([127.027722,37.496692]);
  assert.equal(area.areaName,'강남역');
  const row=Object.values(sales.areas).find(r=>r[0]===area.areaName && r[1]===area.areaType);
  assert.equal(area.koreanClinicSales.won,row[2]);
  assert.equal(area.koreanClinicSales.period,sales.period);
  assert.equal(area.koreanClinicSales.url,sales.source);
  assert.equal(providerPedestrianContext([127.108331,37.350748]),null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/opening-guide-data.json' with {type:'json'};
import housing from '../src/opening-guide/candidate-catchments.json' with {type:'json'};
import trafficData from '../src/opening-guide/station-traffic.json' with {type:'json'};
import staffingData from '../src/opening-guide/staffing-rings.json' with {type:'json'};
import {stationTrafficFor, trafficVolume} from '../src/opening-guide/station-ridership.js';
import {siteAdvice} from '../src/opening-guide-analysis.js';
import {buildSiteDecision} from '../src/opening-guide/site-decision.js';
import {rankOpeningSites} from '../src/opening-guide/ranking.js';
import {guideRadii,radiusLabel} from '../src/opening-guide/radii.js';

const sites = [...data.sites, ...data.comparisonSites].map(site=>({...site,housing:housing.sites[site.id],
  staffing:{...staffingData.sites[site.id],asOf:staffingData.asOf,sourceUrl:staffingData.sourceUrl},
  traffic:stationTrafficFor(site,trafficData)}));
const dates = Object.fromEntries(data.sources.map(s => [s.id,s.asOf]));

test('each site dossier matches its own score, catchment, clinic profile and official district office', () => {
  for (const practice of ['western','korean']) {
    const ranks = new Map(guideRadii.map(r=>[r,rankOpeningSites(sites,practice,r)]));
    for (const radius of guideRadii) {
      const selected = ranks.get(radius);
      for (const site of sites) {
        const rank = selected.find(row => row.siteId === site.id);
        const otherRanks = guideRadii.filter(r=>r!==radius).map(r=>ranks.get(r).find(row=>row.siteId===site.id));
        const dossier = buildSiteDecision({site,practice,radius,rank,otherRanks,advice:siteAdvice[site.id],dates});
        assert.ok(dossier.verdict.startsWith(site.name));
        for(const r of guideRadii)assert.ok(dossier.verdict.includes(radiusLabel(r)));
        assert.deepEqual(dossier.scoreRows, rank.components);
        assert.equal(dossier.headline,siteAdvice[site.id].headline);
        assert.ok(dossier.priorities[0].body.includes(siteAdvice[site.id].profiles[practice]));
        assert.equal(dossier.priorities.length,4);
        assert.ok(dossier.priorities[3].body.includes(trafficVolume(site.traffic)));
        assert.ok(rank.components.find(c=>c.id==='traffic').raw.includes(trafficVolume(site.traffic)));
        assert.ok(dossier.priorities[2].body.includes(site.name + ' 반경 ' + radiusLabel(radius) + ' 아파트'));
        if (rank.maxScore===80 && rank.rank!=null) assert.match(dossier.verdict,/참고 .*위.*80점/);
        assert.ok(dossier.localOffice.label.includes(site.area.split(' ')[1]));
        for (const check of dossier.checks) {
          assert.ok(check.stage && check.title && check.body);
          assert.match(check.source.url,/^https:\/\//);
        }
        assert.match(dossier.sourceDate,/2026-09-30/);
        if (rank.score === null) assert.ok(dossier.scoreNote.includes('보류'));
      }
    }
  }
});

test('missing or stale ranking, missing counts, and a genuinely empty inner catchment remain distinguishable', () => {
  const site = {id:'a',name:'테스트역',region:{},rings:{500:{korean:0},1000:{korean:4}}};
  const params = {site, practice:'korean', radius:500};
  const invalid = buildSiteDecision({...params,rank:{siteId:'previous',score:99,rank:1}});
  assert.ok(invalid.verdict.includes('산정 보류'));
  assert.deepEqual(invalid.scoreRows,[]);
  assert.ok(invalid.priorities[1].body.includes('한의원 0곳'));
  assert.ok(invalid.priorities[1].body.includes('정형·통증 신고 의원 자료 없음'));
  assert.ok(invalid.priorities[2].body.includes('자료 없음'));
  assert.ok(invalid.localOffice.url.includes('law.go.kr'));
  const known = buildSiteDecision({...params,rank:{siteId:'a',rank:1,score:50}});
  assert.ok(known.decisions[0].body.includes('500m 안 등록 한의원은 0곳이고 1km 안에는 4곳'));
  assert.doesNotMatch(JSON.stringify(known),/undefined|NaN/);
});

test('ranking holds give the cause for the active denominator and distinguish a bus site from missing railway data', () => {
  const incomplete={id:'station',name:'테스트역',anchorType:'station',
    rings:{500:{korean:0,musculoskeletal:4,departmentUnknown:1,shops:100}},
    housing:{500:{status:'partial',households:500,missingCount:1}},
    traffic:{status:'available',dailyEvents:5000}};
  const bus={...incomplete,id:'bus',anchorType:'bus',rings:{500:{...incomplete.rings[500],departmentUnknown:0}},
    traffic:{status:'not-applicable'}};
  const note = (site,rank) => buildSiteDecision({site,practice:'korean',radius:500,rank}).scoreNote;
  const held=rankOpeningSites([incomplete,bus],'korean',500,'station');
  const stationReason=note(incomplete,held.find(r=>r.siteId==='station'));
  assert.match(stationReason,/보류.*진료과목 연결 미확인/);
  assert.doesNotMatch(stationReason,/아파트/);
  const busReason=note(bus,held.find(r=>r.siteId==='bus'));
  assert.match(busReason,/정류장.*철도 승하차 지표 적용 대상 밖/);
  assert.doesNotMatch(busReason,/아파트|철도.*자료 미확인/);
  const complete={...incomplete,id:'ready',housing:{500:{status:'available',households:500,missingCount:0}},rings:bus.rings};
  const original=rankOpeningSites([complete,incomplete],'korean',500,'station').find(r=>r.siteId==='station');
  assert.equal(original.maxScore,100);
  assert.match(note(incomplete,original),/진료과목 연결 미확인.*주변 아파트 세대/);
});

test('Daejang dossier shares the integrated rank and directs the visit from the bus stop and apartment gate',()=>{
  const site=sites.find(row=>row.id==='daejang');
  for(const practice of ['western','korean']){
    const rank=rankOpeningSites(sites,practice,500,'integrated').find(row=>row.siteId===site.id);
    const otherRank=rankOpeningSites(sites,practice,1000,'integrated').find(row=>row.siteId===site.id);
    const dossier=buildSiteDecision({site,practice,radius:500,rank,otherRanks:[otherRank],advice:siteAdvice[site.id],dates});
    assert.ok(rank.rank>0 && otherRank.rank>0);
    assert.match(dossier.verdict,/500m.*위.*1km.*위.*통합 순위/);
    assert.match(dossier.scoreNote,/45점.*15점.*10점.*아파트.*승하차.*참고/);
    assert.match(dossier.decisions[0].body,/정류장.*정문.*토요일/);
    assert.doesNotMatch(dossier.scoreNote,/순위 보류|잠정 합계/);
  }
});

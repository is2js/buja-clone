import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/opening-guide-data.json' with {type:'json'};
import housing from '../src/opening-guide/candidate-catchments.json' with {type:'json'};
import trafficData from '../src/opening-guide/station-traffic.json' with {type:'json'};
import {stationTrafficFor, trafficVolume} from '../src/opening-guide/station-ridership.js';
import {siteAdvice} from '../src/opening-guide-analysis.js';
import {buildSiteDecision} from '../src/opening-guide/site-decision.js';
import {rankOpeningSites} from '../src/opening-guide/ranking.js';

const sites = [...data.sites, ...data.comparisonSites].map(site=>({...site,housing:housing.sites[site.id],
  traffic:stationTrafficFor(site,trafficData)}));
const dates = Object.fromEntries(data.sources.map(s => [s.id,s.asOf]));

test('each site dossier matches its own score, catchment, clinic profile and official district office', () => {
  for (const practice of ['western','korean']) {
    const narrow = rankOpeningSites(sites, practice, 500);
    const wide = rankOpeningSites(sites, practice, 1000);
    for (const radius of [500,1000]) {
      const [selected,alternate] = radius === 500 ? [narrow,wide] : [wide,narrow];
      for (const site of sites) {
        const rank = selected.find(row => row.siteId === site.id);
        const otherRank = alternate.find(row => row.siteId === site.id);
        const dossier = buildSiteDecision({site,practice,radius,rank,otherRank,advice:siteAdvice[site.id],dates});
        assert.ok(dossier.verdict.startsWith(site.name));
        assert.deepEqual(dossier.scoreRows, rank.components);
        assert.equal(dossier.headline,siteAdvice[site.id].headline);
        assert.ok(dossier.priorities[0].body.includes(siteAdvice[site.id].profiles[practice]));
        assert.equal(dossier.priorities.length,4);
        assert.ok(dossier.priorities[3].body.includes(trafficVolume(site.traffic)));
        assert.ok(rank.components.find(c=>c.id==='traffic').raw.includes(trafficVolume(site.traffic)));
        assert.ok(dossier.priorities[2].body.includes(site.name + ' 반경 ' + (radius===500?'500m':'1km') + ' 아파트'));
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

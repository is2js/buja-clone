import test from 'node:test';
import assert from 'node:assert/strict';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import housing from '../src/opening-guide/candidate-catchments.json' with {type:'json'};
import staffing from '../src/opening-guide/staffing-rings.json' with {type:'json'};
import traffic from '../src/opening-guide/station-traffic.json' with {type:'json'};
import {stationTrafficFor} from '../src/opening-guide/station-ridership.js';
import {siteClinicDirectory} from '../src/clinic-lifecycle.js';
import {clinicChangeReview} from '../src/opening-guide/clinic-change-review.js';
import {rankOpeningSites} from '../src/opening-guide/ranking.js';

const asOf='2026-12-02';
const row={id:'one',kind:'koreanClinic',meters:500,openedOn:'2026-01-01'};
const site={licenceObservedThrough:asOf,listedFacilities:[],closedFacilities:[]};
const review=(changes,practice='korean')=>clinicChangeReview({...site,...changes},practice,500,asOf);

test('counts licence events within the exact radius, including a registration that also closed',()=>{
  const shut={...row,id:'permit',matchedId:row.id,closedOn:asOf};
  const opened=[row,{...row,id:'two',openedOn:'2026-07-31'}, {...row,id:'rename',openedOn:'2024-02-13'},
    {...row,id:'outside',exactMeters:500.01},{...row,id:'late',openedOn:'2026-12-03'},
    {...row,id:'western',kind:'clinic'}];
  const closed=[shut,{...shut},{...shut,id:'prior',openedOn:'2024-06-06',closedOn:'2026-01-05'},
    {...shut,id:'other-year',closedOn:'2025-12-31'},{...shut,id:'no-location',meters:null}];
  const result=review({listedFacilities:opened,closedFacilities:closed});
  assert.deepEqual([result.opened,result.closed,result.openedAndClosed],[2,2,1]);
  const shortLived=review({closedFacilities:[shut]});
  assert.deepEqual([shortLived.opened,shortLived.closed],[1,1]);
});

test('distinguishes observed zero from missing coverage, and scopes the medical interpretation',()=>{
  assert.equal(review({}).opened,0);
  assert.equal(review({licenceObservedThrough:'2025-12-31'}).closed,null);
  assert.equal(review({listedFacilities:undefined}).opened,null);
  assert.match(review({},'western').heading,/인접 경쟁.*한의원/);
  assert.match(review({},'western').context,/정형·통증 의원/);
});

test('adding the new context preserves points, ranks, ties and withheld scores for all guide variants',()=>{
  const cutoff=guide.sources.find(source=>source.id==='hira').asOf;
  const baseline=[...guide.sites,...guide.comparisonSites].map(s=>({...s,housing:housing.sites[s.id],
    staffing:{...staffing.sites[s.id],asOf:staffing.asOf,facilityAsOf:cutoff},traffic:stationTrafficFor(s,traffic)}));
  const updated=baseline.map(s=>({...s,...siteClinicDirectory(s,cutoff,1500)}));
  const metrics=rows=>rows.map(({siteId,score,rank,maxScore,tied,missing,components})=>
    [siteId,score,rank,maxScore,tied,missing,components.map(p=>[p.id,p.points,p.included])]);
  for(const radius of [500,1000,1500]) for(const practice of ['korean','western']) for(const basis of ['integrated','station']){
    const ranked=rankOpeningSites(updated,practice,radius,basis);
    assert.deepEqual(metrics(ranked),metrics(rankOpeningSites(baseline,practice,radius,basis)));
    assert.ok(ranked.every(r=>r.clinicChanges.heading.includes('한의원')));
  }
});

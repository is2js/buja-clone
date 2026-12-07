import test from 'node:test';
import assert from 'node:assert/strict';
import {assessCandidate, priorityData, profiles, rankCandidates} from '../src/opening-priority/model.js';
import guide from '../src/opening-guide-data.json' with {type:'json'};
import metro from '../public/data/clinic-metro.json' with {type:'json'};
import {distanceMeters} from '../src/walking.js';

test('all guide and four new Seongnam points use the actual markers counted inside 1km',()=>{
  const ids=new Set(priorityData.sites.map(s=>s.id));
  const guideSites=[...guide.sites,...guide.comparisonSites];
  assert.equal(ids.size,guideSites.length+4);
  for(const site of guideSites)assert.ok(ids.has(site.id));
  for(const site of priorityData.sites){
    if(!site.guideId){
      const station=metro.stations.find(s=>site.name===s.name+'역');
      assert.deepEqual(site.coordinate,station.coordinate);
      assert.equal(site.closureCount,null);
    }
    assert.equal(new Set(site.nearby.map(p=>p.id)).size,site.nearby.length);
    assert.equal(site.korean,site.nearby.filter(p=>p.kind==='koreanClinic').length);
    assert.equal(site.western,site.nearby.filter(p=>p.kind==='clinic' && (p.orthopedics || p.pain)).length);
    assert.ok(site.nearby.every(p=>distanceMeters(p.coordinate,site.coordinate)<=1000));
    if(site.rent.kind==='street'){
      const p=site.nearby.find(p=>p.id===site.rent.reference.id);
      assert.ok(p?.address && p.meters<=500);assert.deepEqual(p.coordinate,site.rent.reference.coordinate);
    }
    if(site.rent.kind==='unknown')assert.equal(site.rent.monthlyManwon,null);
    else assert.equal(site.rent.monthlyManwon,site.rent.wonPerM2*priorityData.rentAreaM2/10000);
  }
});

test('no province price substitution or fabricated score when evidence is missing',()=>{
  const s=priorityData.sites.find(s=>s.id==='daejang');
  const site={...s, rent:{kind:'unknown',monthlyManwon:null}};
  const row=assessCandidate(site);
  assert.equal(row.parts.find(c=>c.id==='rent').points,null);
  assert.equal(row.complete,false);assert.equal(Math.round((row.upperScore-row.score)*10)/10,profiles.capital.weights.rent);
  const partial=assessCandidate({...s,households:null});
  assert.equal(partial.parts.find(c=>c.id==='housing').points,null);
  assert.equal(assessCandidate(s,'capital',s.coordinate).commuteKm,0);
  assert.throws(()=>assessCandidate(s,'unknown'));
});

test('profile switches recompute the full ranking and ties share a rank',()=>{
  for(const id of Object.keys(profiles)){
    assert.equal(Object.values(profiles[id].weights).reduce((a,b)=>a+b),100);
    const ranked=rankCandidates(id).filter(s=>s.rank!==null);
    assert.ok(ranked.length>0);
    for(let i=0;i<ranked.length;i++){
      const r=ranked[i];assert.ok(r.complete && r.score===r.upperScore && r.score>=0 && r.score<=100);
      assert.equal(r.rank,i && ranked[i-1].score===r.score?ranked[i-1].rank:i+1);
      if(i) assert.ok(r.score<=ranked[i-1].score);
    }
    for(const s of rankCandidates(id).filter(s=>!s.complete)) assert.equal(s.rank,null);
  }
});

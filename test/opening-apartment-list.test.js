import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {sameHousingSnapshot} from '../src/opening-guide/candidate-housing.js';

const readJson=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const guide=readJson('src/opening-guide-data.json');
const snapshots=readJson('src/opening-guide/candidate-catchments.json').sites;
const apartments=readJson('public/data/real/apartments/catchment.json');

test('후보별 세 반경의 순서·실명 단지·등록 세대수가 점수표에 사용된 집계와 일치한다',()=>{
  for(const site of [...guide.sites,...guide.comparisonSites]){
    for(const radius of [500,1000,1500]){
      const result=getApartmentCatchment(apartments,site.coordinate,radius);
      const label=site.name+' '+radius+'m';
      assert.ok(sameHousingSnapshot(snapshots[site.id][radius],result),label);
      assert.ok(result.complexes.every((row,i,rows)=>row.name.trim() && row.distanceM<=radius &&
        (i===0 || rows[i-1].distanceM<=row.distanceM)),label);
      assert.equal(new Set(result.complexes.map(row=>row.id)).size,result.complexes.length,label);
      const known=result.complexes.filter(row=>Number.isFinite(row.households));
      if(known.length)assert.equal(known.reduce((sum,row)=>sum+row.households,0),result.households,label);
    }
  }
});

test('공개 단지 자료의 기준일이나 명단 수가 달라진 후보지는 예전 합계에 연결하지 않는다',()=>{
  const site=guide.sites[0];
  const result=getApartmentCatchment(apartments,site.coordinate,500);
  const summary=snapshots[site.id][500];
  assert.equal(sameHousingSnapshot({...summary,asOf:'2000-01-01'},result),false);
  assert.equal(sameHousingSnapshot({...summary,complexCount:summary.complexCount+1},result),false);
});

test('같은 역의 다른 한의원을 선택하면 해당 위치를 중심으로 단지 목록도 달라진다',()=>{
  const nearby=guide.sites.find(row=>row.id==='migeum').nearby;
  const lists=['더윤한의원','덕윤한의원'].map(name=>{
    const clinic=nearby.find(row=>row.name===name);
    return getApartmentCatchment(apartments,clinic.coordinate,500).complexes.map(row=>row.id);
  });
  assert.ok(lists.every(ids=>ids.length>0));
  assert.notDeepEqual(lists[0].toSorted(),lists[1].toSorted());
});

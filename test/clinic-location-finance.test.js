import test from 'node:test';
import assert from 'node:assert/strict';
import {publicFinance,compareLedger,estimateMonthlyRent} from '../src/clinic-location-study/finance.js';
import source from '../src/clinic-location-study/finance-data.json' with {type:'json'};
import study from '../src/clinic-location-study/study.json' with {type:'json'};

const actual = {rentMonth:'2026-10',salesMonth:'2026-10',rentManwon:'230',salesManwon:'4000',basis:'records'};
const asOf = new Date('2026-12-07T04:00:00Z');

test('public economic data preserves the original spatial unit and does not follow a relocated clinic ID',()=>{
  const [id, [lon,lat,province,area]] = Object.entries(source.byPoint).find(([,point])=>point[3] && point[4]!=null);
  const clinic = {id, address:province+' 주소', coordinate:[lon,lat]};
  const result = publicFinance(clinic);
  assert.equal(result.rent.matched,true);
  assert.ok(result.rent.label.includes(area));
  assert.ok(result.rent.series.some(row=>row.label==='2층' && row.wonPerM2>0));
  assert.equal(result.industry[0].monthlyWon,Math.round(result.industry[0].salesMillionWon*1e6/result.industry[0].businesses/12));
  const relocated = publicFinance({...clinic,coordinate:[lon+.1,lat]});
  assert.equal(relocated.rent.matched,false);
  assert.equal(relocated.market,null);
  const unknown = publicFinance({id,coordinate:[lon,lat]});
  assert.equal(unknown.market,null);
  assert.deepEqual(unknown.industry,[]);
  assert.deepEqual(unknown.rent.series,[]);
});

test('Seoul and Gyeonggi use their own regional releases and preserve the Seoul won / Gyeonggi count units',()=>{
  const groups = new Map();
  for(const clinic of study.clinics) {
    const finance = publicFinance(clinic);
    assert.ok(clinic.address.startsWith(finance.regionLabel) || finance.regionLabel.startsWith(clinic.address.split(' ')[0]));
    const province = finance.regionLabel.slice(0,2);
    const reference = source.industry[province][0];
    assert.equal(finance.industry[0].businesses,reference.businesses);
    if (!finance.rent.matched) {
      assert.equal(finance.rent.label,province+' 전체 · 집합상가');
      assert.equal(finance.rent.series.find(row=>row.label==='2층').wonPerM2,source.rent.byProvince[province]['계']['2층']);
    }
    if (!finance.market) continue;
    if (province==='서울') {
      assert.ok(Number.isFinite(finance.market.won));
      assert.equal(finance.market.transactions,undefined);
    } else {
      assert.ok(Number.isFinite(finance.market.transactions));
      assert.equal(finance.market.won,undefined);
    }
    groups.set(province, finance);
  }
  assert.equal(groups.size,2);
  assert.notEqual(groups.get('서울').industry[0].businesses,groups.get('경기').industry[0].businesses);
  assert.deepEqual(groups.get('서울').industry.map(row=>row.year),groups.get('경기').industry.map(row=>row.year));
});

test('actual lease and total revenue must cover the same completed month; assumptions can model a future month',()=>{
  const result=compareLedger(actual,asOf);
  assert.equal(result.rentShare,5.75);
  assert.equal(result.occupancyShare,null);
  assert.equal(compareLedger({...actual,feesManwon:30},asOf).occupancyShare,6.5);
  for (const patch of [{basis:'market'},{salesMonth:'2026-09'},{rentMonth:'bad'},{rentManwon:' '},{rentManwon:false},{feesManwon:-2}]) {
    assert.equal(compareLedger({...actual,...patch},asOf).valid,false);
  }
  const next={...actual,rentMonth:'2026-12',salesMonth:'2026-12'};
  assert.equal(compareLedger(next,asOf).valid,false);
  assert.equal(compareLedger({...next,basis:'scenario'},asOf).valid,true);
  const zero = compareLedger({...actual,salesManwon:0},asOf);
  assert.equal(zero.valid,true);
  assert.equal(zero.rentShare,null);
  assert.equal(compareLedger({...actual,rentManwon:0,feesManwon:0},asOf).occupancyShare,0);
});

test('floor rent estimate uses supplied contract area with deposit already converted',()=>{
  assert.equal(estimateMonthlyRent(14_000,'100'),1_400_000);
  assert.equal(estimateMonthlyRent(10_700,'50.5'),540_350);
  for(const area of ['',null,-1,0,'abc',Infinity])assert.equal(estimateMonthlyRent(14_000,area),null);
});

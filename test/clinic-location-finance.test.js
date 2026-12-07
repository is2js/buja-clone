import test from 'node:test';
import assert from 'node:assert/strict';
import {publicFinance,compareLedger,estimateMonthlyRent} from '../src/clinic-location-study/finance.js';
import source from '../src/clinic-location-study/finance-data.json' with {type:'json'};

const actual = {rentMonth:'2026-10',salesMonth:'2026-10',rentManwon:'230',salesManwon:'4000',basis:'records'};
const asOf = new Date('2026-12-07T04:00:00Z');

test('public economic data preserves the original spatial unit and does not follow a relocated clinic ID',()=>{
  const [id, [lon,lat,area]] = Object.entries(source.rent.byClinic)[0];
  const result = publicFinance({id,coordinate:[lon,lat]});
  assert.equal(result.rent.matched,true);
  assert.ok(result.rent.label.includes(area));
  assert.ok(result.rent.series.some(row=>row.label==='2층' && row.wonPerM2>0));
  assert.equal(result.industry[0].monthlyWon,Math.round(result.industry[0].salesMillionWon*1e6/result.industry[0].businesses/12));
  assert.equal(publicFinance({id,coordinate:[lon+.1,lat]}).rent.matched,false);
  assert.equal(publicFinance({id:'unknown'}).market,null);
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

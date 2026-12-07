import test from 'node:test';
import assert from 'node:assert/strict';
import {compareAnchors, monthlyGroups, compareMonthlyGroup} from '../src/clinic-location-study/pattern-model.js';

const makeClinic=(id,meters,households)=>({id,anchors:[{id:'rail',meters},{id:'bus',meters:1100}],
  housing:{households},competition:{korean:2},shops:{total:15}});
const clinics=[makeClinic('a',100,0),makeClinic('b',300,null),makeClinic('c',500,800),makeClinic('d',1500,2000)];
const entry=(sales,basis='records')=>({basis,rentMonth:'2026-10',salesMonth:'2026-10',rentManwon:200,salesManwon:sales,feesManwon:''});

test('nearest 1km anchor is exclusive and median distinguishes a measured zero from missing',()=>{
  const [rail,bus]=compareAnchors(clinics,[{id:'rail',name:'역'},{id:'bus',name:'정류장'}]);
  assert.equal(rail.count,3);assert.equal(bus.count,0);
  assert.deepEqual([rail.metrics[1].value,rail.metrics[1].known],[400,2]);
  assert.equal(bus.metrics[1].value,null);
});

test('only same-month actual entries populate relative sales groups; ties stay together',()=>{
  const input={a:entry(1000),b:entry(2000),c:entry(3000),d:entry(4000)};
  const group=monthlyGroups(clinics,input).get('2026-10'), result=compareMonthlyGroup(group);
  assert.deepEqual([result.cut,result.higher,result.others],[2500,2,2]);
  assert.equal(result.metrics[0].higher,3500);
  assert.equal(result.metrics.find(m=>m.unit==='세대').others,null);
  assert.equal(compareMonthlyGroup(group.map(r=>({...r,sales:3000}))),null);
  const mixed={...input,a:entry(1000,'scenario'),b:{...entry(2000),rentMonth:'2026-08'}};
  assert.equal(monthlyGroups(clinics,mixed).get('2026-10').length,2);
  const zeroSales=monthlyGroups(clinics,{a:entry(0)}).get('2026-10')[0];
  assert.equal(zeroSales.sales,0);assert.equal(zeroSales.rentShare,null);
  assert.equal(compareMonthlyGroup([]),null);
});

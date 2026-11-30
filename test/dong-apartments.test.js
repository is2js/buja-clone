import test from 'node:test';
import assert from 'node:assert/strict';
import { matchDongApartments, createDongApartments } from '../src/dong-apartments.js';

const legal = {kind:'legal', area:'11', code:'legal:1171010100', sourceCode:'1171010100', guCode:'11710', name:'잠실동'};
const admin = {...legal, kind:'dong', code:'1171058000'};
const boundary = {contains: ([x,y]) => x > 127 && x < 128 && y > 37 && y < 38};
const national = {source:{label:'공식 단지 자료', asOf:'2026-08-31'}, items:[
  {id:'N1', name:'가단지', area:'11', address:'서울특별시 송파구 잠실동 1', sourceLegalCode:'1171010100'},
  {id:'N2', name:'나단지', area:'11', address:'서울특별시 송파구 잠실동 2', sourceLegalCode:'1171010100'},
  {id:'N3', name:'이름만 일치', area:'11', address:'서울특별시 송파구 잠실동 3', sourceLegalCode:'1171010200'},
  {id:'N4', name:'주소 충돌', area:'11', address:'서울특별시 송파구 풍납동 4', sourceLegalCode:'1171010100'},
]};
const location = {id:'seoul:L1',nationalId:'N1',name:'가단지',area:'11', locationVerified:true, coordinate:[127.1,37.5]};
const points = [location, {...location,id:'seoul:L2',nationalId:null,name:'별도 자료'},
  {...location,id:'seoul:outside',coordinate:[126,37.5]}, {...location,id:'seoul:sample',sample:true}];

test('legal dong joins exact parcel codes and coordinate-in-boundary records, preserving unlinked coincident rows', () => {
  const items = matchDongApartments(legal, boundary, national, points);
  assert.deepEqual(items.map(i=>i.id).sort(), ['N1','N2','seoul:L2']);
  assert.equal(items[0].id, 'N1');
  assert.deepEqual(items[0].coordinate, location.coordinate);
  assert.equal(items[0].source, national.source.label);
  assert.equal(items.find(i=>i.id==='N2').coordinate, null);
  assert.equal(matchDongApartments(legal, null, national, points).length, 2);
  assert.deepEqual(matchDongApartments(admin, boundary, national, points).map(i=>i.id).sort(), ['seoul:L1','seoul:L2']);
  assert.deepEqual(matchDongApartments(admin, null, national, points), []);
});

test('a subordinate legal ri belongs only to its own eup/myeon and source address', () => {
  const eup = {kind:'legal', area:'41', sourceCode:'4122025000', name:'팽성읍'};
  const record = {id:'r1',name:'중앙',area:'41',address:'경기도 평택시 팽성읍 객사리 63',sourceLegalCode:'4122025021'};
  const records = {items:[record, {...record,id:'r2',sourceLegalCode:'4122026021'}]};
  assert.deepEqual(matchDongApartments(eup, null, records, []).map(i=>i.id), ['r1']);
});

test('switching dongs discards pending results and opening detail retains address-only status', async () => {
  let resolveArea;
  const app = Object.assign(createDongApartments({
    loadArea:() => new Promise(resolve=>{resolveArea=resolve;}),
    getBoundary:()=>boundary,
  }), {selectedDong:legal.code,mapSelectedRegion:legal,mapDataMode:'real',mapDisplay:'2d',tab:'map',data:{geo:{},actualApartments:points}});
  const first = app.refreshDongApartments();
  assert.equal(app.dongApartments.status, 'loading');
  app.selectedDong=admin.code; app.mapSelectedRegion=admin;
  await app.refreshDongApartments();
  resolveArea(national); await first;
  assert.equal(app.dongApartments.code, admin.code);
  assert.equal(app.dongApartments.items.length, 2);
  app.selectedDong=legal.code; app.mapSelectedRegion=legal;
  const next = app.refreshDongApartments(); resolveArea(national); await next;
  app.openDongApartment({id:'N2'});
  assert.equal(app.selectedApartment.name, '나단지');
  assert.equal(app.selectedApartment.coordinate, null);
  app.mapDisplay = '3d';
  await app.refreshDongApartments();
  assert.equal(app.dongApartments.status, 'idle');
  assert.deepEqual(app.dongApartments.items, []);
});

test('failed address feed preserves separately matched positions and can be retried', async () => {
  let failed=true;
  const app=Object.assign(createDongApartments({
    loadArea:async()=>{if(failed) throw new Error('offline'); return national;},
    loadLocations:async()=>({items:points}), getBoundary:()=>boundary,
  }), {selectedDong:legal.code,mapSelectedRegion:legal,mapDataMode:'real',mapDisplay:'2d',tab:'map',data:{geo:{}}});
  await app.refreshDongApartments();
  assert.equal(app.dongApartments.status,'partial');
  assert.equal(app.dongApartments.locatedCount,2);
  failed=false; await app.refreshDongApartments();
  assert.equal(app.dongApartments.status,'ready');
  assert.equal(app.dongApartments.items.length,3);
});

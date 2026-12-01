import test from 'node:test';
import assert from 'node:assert/strict';
import {groupRoomPins,roomsInRadius,visibleShopPins,SurveyMapState} from '../src/opening-guide/linked-map-survey.js';

test('shop pins declutter in screen space and keep the focused shop cell available',()=>{
  const areas=[[30,30],[33,31],[110,110],[-3,20]].map((coordinate,i)=>({id:String(i),coordinate}));
  const project=([x,y])=>({x,y});
  assert.deepEqual(visibleShopPins(areas,project,200,200).map(a=>a.id),['0','2']);
  assert.deepEqual(visibleShopPins(areas,project,200,200,'1').map(a=>a.id),['1','2']);
});

test('room pins respect the selected catchment and picking outside keeps the form closed',()=>{
  const center=[127,37],near=[127.001,37],far=[127.008,37];
  const rooms=[{coordinate:near},{coordinate:far},{coordinate:null}];
  assert.deepEqual(roomsInRadius(rooms,center,500),rooms.slice(0,1));
  assert.deepEqual(roomsInRadius(rooms,center,1000),rooms.slice(0,2));
  const events=[];
  const state=new SurveyMapState({site:{coordinate:center},radius:500,hideMarkerPreview(){},dispatchEvent:e=>events.push(e)});
  state.togglePick(); state.pick(far);
  assert.ok(state.picking && state.hint);
  state.pick(near);
  assert.equal(state.picking,false);assert.equal(events.length,1);
  assert.equal(events[0].type,'guide-room-picked');assert.deepEqual(events[0].detail.coordinate,near);
});

test('two floors sharing a coordinate open distinct room choices without moving either pin',()=>{
  const rooms=['101','202'].map(id=>({id,label:id+'호',coordinate:[127,37],status:'unverified'}));
  const groups=groupRoomPins(rooms);
  assert.equal(groups.length,1);assert.deepEqual(groups[0].coordinate,rooms[0].coordinate);
  const host={hideMarkerPreview(){}};
  const state=new SurveyMapState(host);
  state.inspect(groups[0],true);
  assert.deepEqual(state.roomChoiceIds,['101','202']);
});

test('site changes discard a late shop result and distinguish a failed request from zero shops',async()=>{
  const pending=[];
  const host={active:true,site:{id:'a'},radius:500,applyShopFocus(){}};
  const state=new SurveyMapState(host,()=>new Promise((resolve,reject)=>pending.push({resolve,reject})));
  const first=state.ensureShops();
  host.site={id:'b'};state.reset();const second=state.ensureShops();
  pending[0].resolve({areas:[{id:'a'}]});await first;
  assert.equal(state.data,null);assert.equal(state.state,'loading');
  pending[1].reject(Error());await second;assert.equal(state.state,'error');
  state.state='idle';const retry=state.ensureShops();
  pending[2].resolve({areas:[],total:0});await retry;
  assert.equal(state.state,'ready');assert.equal(state.data.total,0);
});

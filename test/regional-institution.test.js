import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {measureTrip,salesForKind} from '../src/regional-guide/institution-model.js';

const read=p=>JSON.parse(readFileSync(new URL('../src/'+p+'.json',import.meta.url),'utf8'));
const reference=read('regional-guide/institution-data');

test('published annual provincial peers use their own business counts and currency unit',()=>{
  for(const kind of ['koreanClinic','clinic']){
    const peers=salesForKind(reference.provinceSales,kind);
    assert.equal(peers.length,2);
    assert.equal(Number(peers[0].year),Number(peers[1].year)+1);
    for(const peer of peers)assert.equal(peer.monthly,peer.salesMillionWon*1e6/(peer.businesses*12));
  }
});

test('representative points resolve to local observation or bus-stop records',()=>{
  for(const region of ['gimhae','namhae']){
    const clinics=read(region+'-clinics');
    for(const row of [...clinics.facilities,...clinics.events]){
      if(!row.coordinate)continue;
      const point=row.coordinate.join(',');
      if(region==='namhae'){
        const stop=reference.namhaeStops.byPoint[point];
        assert.ok(stop?.name && Number.isFinite(stop.meters));
      }else{
        const code=reference.gimhaeFlow.byPoint[point];
        if(code)assert.ok(reference.gimhaeFlow.areas[code].dailyVisitors>=0);
      }
    }
  }
  assert.equal(Object.keys(reference.gimhaeFlow.areas).length,19);
  assert.equal(Object.keys(reference.namhaeFlow.months).length,3);
});

test('route lookup requires matching anchor identity, anchor point and destination',()=>{
  const anchor={id:'office',coordinate:[128,35]}, provider={coordinate:[128.001,35]};
  const walks={sites:{office:{coordinate:anchor.coordinate,facilities:{'128.001,35':{meters:100}}}}};
  assert.equal(measureTrip(anchor,provider,walks).route.meters,100);
  assert.equal(measureTrip({...anchor,coordinate:[128.0001,35]},provider,walks).route,null);
  assert.equal(measureTrip({...anchor,id:'another'},provider,walks).route,null);
  assert.ok(measureTrip(anchor,provider,walks).meters>0);
  assert.deepEqual(measureTrip(anchor,{},walks),{});
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {studyCamera,studyFocusPeers,studyMarkers,studyOverview} from '../src/clinic-location-study/study-map-view.js';
import {mapProjection} from '../src/map.js';

const clinic={id:'clinic',coordinate:[127.02,37.49]},anchor={id:'station',coordinate:[127.034,37.5]};
test('the station and clinic share a padded overview on compact and wide screens',()=>{
  for(const [w,h] of [[290,184],[430,215]]){
    for(const origin of [anchor,clinic]){
      const view=studyOverview(clinic,origin,w,h), camera=studyCamera(view);
      assert.ok(camera.pitch>0 && camera.zoom>12 && camera.zoom<19);
      for(const point of [clinic,origin]){
        const [x,y]=mapProjection.toXY(...point.coordinate);
        assert.ok((x-view.x)/view.w>.09 && (x-view.x)/view.w<.91);
        assert.ok((y-view.y)/(view.w*view.ratio)>.09 && (y-view.y)/(view.w*view.ratio)<.91);
      }
    }
  }
  assert.equal(studyOverview(clinic,null,300,170),null);
});
test('nearby pins preserve selection, coincident clinics and the anchor as distinct features',()=>{
  const atAnchor={id:'peer',coordinate:anchor.coordinate};
  const edges=[clinic,atAnchor,atAnchor,{...clinic,id:'same-suite'},{id:'far',coordinate:[126.9,37.35]}];
  const groups=studyMarkers(clinic,anchor,edges);
  assert.deepEqual(groups.map(g=>[g.kind,g.rows.map(row=>row.id)]),[
    ['selected',['clinic','same-suite']],['neighbour',['peer']],['anchor',['station']],
  ]);
});

test('a station-front selection keeps other visible neighbourhood locations in a compact overview',()=>{
  const closeAnchor={id:'stop',coordinate:[127.02,37.4901]};
  const adjacent={id:'another',coordinate:[127.0226,37.49]};
  const nextDoor={id:'neighbour',coordinate:[127.0227,37.49]};
  const outlying={id:'distant',coordinate:[127.015,37.49]};
  const markers=studyMarkers(clinic,closeAnchor,[outlying,{...clinic,id:'same'},nextDoor,adjacent,{...closeAnchor,id:'shared-stop'}]);
  const focus=studyFocusPeers(clinic,closeAnchor,markers);
  assert.deepEqual(focus,[adjacent.coordinate,nextDoor.coordinate]);
  const view=studyOverview(clinic,closeAnchor,310,185,focus);
  for(const coordinate of focus){
    const [x,y]=mapProjection.toXY(...coordinate);
    assert.ok(view.x<x && x<view.x+view.w && view.y<y && y<view.y+view.w*view.ratio);
  }
});

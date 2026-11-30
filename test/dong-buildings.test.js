import test from 'node:test';
import assert from 'node:assert/strict';
import { createDongBuildingLayer } from '../src/dong-buildings.js';
import { createDongBoundary } from '../src/dong-boundary.js';
import { mapProjection } from '../src/map.js';

const [x,y]=mapProjection.toXY(127.02,37.51);
const path=(a,b,w,h)=>`M${x+a},${y+b}l${w},0l0,${h}l-${w},0z`;
const pt=(a,b)=>mapProjection.toLL(x+a,y+b);
const region={code:'legal:test',kind:'legal',path:path(0,0,8,8)+' '+path(3,2,3,4)+' '+path(10,0,1,1)};
const boundary=createDongBoundary(region,{});

function footprint(id, a, b, source='osm') {
  return {type:'Feature',properties:{id,name:'<건물 '+id+'>',source,height:6,heightSource:'levels',levels:2},
    geometry:{type:'Polygon',coordinates:[[pt(a,b),pt(a+.2,b),pt(a+.2,b+.2),pt(a,b+.2),pt(a,b)]]}};
}
function fixture(overrides={}) {
  const sources={
    manifest:()=>({tileSize:.02,tiles:[{id:'1',bounds:boundary.bounds}]}),
    tile:()=>[footprint('safe',1,1),footprint('hole',4,4),footprint('outside',-1,-1)],
    wfs:()=>({features:[],metadata:{}}),...overrides,
  };
  return {...createDongBuildingLayer({sources,delay:0}), tab:'map',mapDisplay:'2d',mapDataMode:'real',
    selectedDong:region.code,mapSelectedRegion:region,mapView:{x:x-.5,y:y-.5,w:9,ratio:1,pixelWidth:440},data:{geo:{}},renderMap(){}};
}
const turn=()=>new Promise(resolve=>setTimeout(resolve,5));

test('boundary membership honors holes, islands and uses an interior zoom point',()=>{
  assert.ok(boundary.contains(pt(1,1)));
  assert.ok(!boundary.contains(pt(4,4)));
  assert.ok(boundary.contains(pt(10.5,.5)));
  assert.ok(boundary.contains(boundary.center));
  assert.equal(createDongBoundary({...region,path:null},{}),null);
  const admin={code:'adm',kind:'dong'};
  const alt=createDongBoundary(admin,{dong:{adm:{d:path(22,22,2,2)}}});
  assert.ok(alt.contains(pt(23,23)));
  assert.ok(!alt.contains(pt(1,1)));
});

test('only in-view centers inside the selected polygon yield SVG and explicit building information',async()=>{
  const app=fixture();
  app.scheduleDongBuildings(); await turn();
  assert.equal(app.dongBuildingStatus.count,1);
  assert.equal(app.dongBuildingStatus.state,'ready');
  assert.match(app.dongBuildingMarkup,/data-dong-building="osm:safe"/);
  assert.match(app.dongBuildingMarkup,/&lt;건물 safe&gt;/);
  assert.doesNotMatch(app.dongBuildingMarkup,/<건물|hole|outside/);
  app.pickDongBuilding(app.dongBuildingPreview[0].id);
  assert.equal(app.dongBuildingInfo.title,'<건물 safe>');
  assert.match(app.dongBuildingInfo.meta,/추정/);
  assert.match(app.dongBuildingMarkup,/is-selected/);
  assert.ok(boundary.contains(app.dongBuildingCoordinate()));
  app.dongBuildingsEnabled=false; app.scheduleDongBuildings();
  assert.equal(app.dongBuildingCoordinate(),null);
  assert.equal(app.dongBuildingInfo,null);
  assert.equal(app.dongBuildingMarkup,'');
});

test('WFS failure leaves usable OSM outlines and retry distinguishes incomplete results from empty data',async()=>{
  const app=fixture({wfs:async()=>{throw new Error('offline');}});
  app.vworldAvailable=true; app.scheduleDongBuildings(); await turn();
  assert.equal(app.dongBuildingStatus.state,'partial');
  assert.equal(app.dongBuildingStatus.osmCount,1);
  assert.ok(app.dongBuildingStatus.canRetry);
  const noSource=fixture({tile:()=>[]});
  noSource.scheduleDongBuildings(); await turn();
  assert.equal(noSource.dongBuildingStatus.state,'empty');
});

test('out of order responses and a switch to 3D cannot restore stale building paths',async()=>{
  let complete;
  const app=fixture({tile:()=>new Promise(r=>{complete=r;})});
  app.scheduleDongBuildings(); await turn();
  app.mapDisplay='3d';app.scheduleDongBuildings();
  complete([footprint('old',1,1)]);await turn();
  assert.equal(app.dongBuildingStatus.state,'off');assert.equal(app.dongBuildingMarkup,'');
  app.mapDisplay='2d';app.mapSelectedRegion={...region,path:null};app.scheduleDongBuildings();
  assert.equal(app.dongBuildingStatus.state,'missing');
});

test('WFS-only flat footprints retain their source and unknown height',async()=>{
  const feature=footprint('official',1,1,'vworld');
  Object.assign(feature.properties,{height:null,heightSource:'unknown',levels:null});
  const app=fixture({tile:()=>[],wfs:()=>({features:[feature],metadata:{truncated:true}})});
  app.vworldAvailable=true; app.scheduleDongBuildings(); await turn();
  assert.equal(app.dongBuildingStatus.state,'partial'); assert.equal(app.dongBuildingStatus.vworldCount,1);
  assert.ok(app.dongBuildingStatus.limited);
  app.pickDongBuilding('vworld:official');
  assert.match(app.dongBuildingInfo.source,/브이월드/); assert.match(app.dongBuildingInfo.meta,/높이 정보 없음/);
});

test('3D focus prefers a raised building unless the user picked a flat outline',async()=>{
  const flat=footprint('flat',3.8,6.2), raised=footprint('raised',.5,.5);
  Object.assign(flat.properties,{height:null,heightSource:'unknown',levels:null});
  const app=fixture({tile:()=>[flat,raised]});
  app.scheduleDongBuildings(); await turn();
  const nearest=app.dongBuildingCoordinate(), for3d=app.dongBuildingCoordinate(true);
  assert.ok(boundary.contains(nearest) && boundary.contains(for3d));
  assert.notDeepEqual(nearest,for3d);
  app.pickDongBuilding('osm:flat');
  assert.deepEqual(app.dongBuildingCoordinate(true),nearest);
});

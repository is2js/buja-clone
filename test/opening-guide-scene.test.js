import test from 'node:test';
import assert from 'node:assert/strict';
import {OpeningMapScene} from '../src/opening-guide/linked-map-3d.js';

function exercise(t) {
  const previous = globalThis.document;
  globalThis.document = {baseURI:'https://example.org/buja-clone/opening-guide/', createElement:()=>({})};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  const restored = [];
  let create, options, overlay, destroyed=false;
  const view = {center:[127.1,37.4],zoom:15.5,bearing:27,pitch:44};
  const instance = {getView:()=>view,setView:next=>Object.assign(view,next),
    destroy:()=>{destroyed=true;},setClinicOverlay:state=>{overlay=state;}};
  const engine = {
    svgPathToGeometry:()=>({type:'MultiPolygon',coordinates:[]}),
    svgViewToCamera:mapView=>({center:mapView.center,zoom:mapView.zoom}),
    cameraToSvgView:(center,zoom)=>({center,zoom}),
    createSample3D:settings=>{options=settings;return new Promise(resolve=>{create=()=>resolve(instance);});}
  };
  const host = {nav:{mapView:{center:[127.1,37.4],zoom:15.5}}, rows:[], radius:500,selectedIndex:-1,
    site:{id:'initial',name:'첫 후보',coordinate:[127.1,37.4]},
    dimensions:()=>({width:700,height:300}),querySelector:()=>({replaceChildren(){}}),
    showMap:()=>restored.push(1),updateMode(){},updateNotice(){}};
  const guide = new OpeningMapScene(host, async()=>engine);
  return {guide,host,restored,request:()=>options,resolve:()=>create(),overlay:()=>overlay,destroyed:()=>destroyed};
}

test('a cancelled guide scene cannot reattach after the user switches to 2D',async t=>{
  const s=exercise(t);
  const start=s.guide.open();
  await Promise.resolve();
  s.guide.close();
  assert.ok(s.request().signal.aborted);
  s.resolve();await start;
  assert.equal(s.guide.active,false);
  assert.ok(s.destroyed());
  assert.equal(s.restored.length,1);
});

test('a selected administrative boundary replaces the anchor ring and clears on returning to county hall',async t=>{
  const s=exercise(t);
  const center=s.host.site.coordinate;
  s.host.site={id:'village',name:'읍면리',coordinate:center,boundary:{path:'M0,0L1,0L1,1Z'}};
  const start=s.guide.open();await Promise.resolve();s.resolve();await start;
  assert.equal(s.guide.scene.getView().regionFeatures.features[0].properties.code,'village');
  assert.deepEqual(s.overlay().candidates,[]);
  s.host.site={id:'hall',name:'군청',coordinate:center};
  s.guide.syncOverlay();
  assert.deepEqual(s.guide.scene.getView().regionFeatures.features,[]);
  assert.equal(s.overlay().candidates[0].name,'군청');
});

test('the map uses the current site, selected institution and radius after an asynchronous mount',async t=>{
  const s=exercise(t);
  const start=s.guide.open();await Promise.resolve();
  assert.equal(s.request().buildingRoot,'https://example.org/buja-clone/data/buildings/');
  s.host.site={id:'next',name:'다음 후보',coordinate:[127.15,37.45]};
  s.host.nav.mapView={center:s.host.site.coordinate,zoom:16};
  s.host.rows=[{name:'기관',coordinate:[127.16,37.45]}];s.host.selectedIndex=0;s.host.radius=1000;
  s.resolve();await start;
  assert.deepEqual(s.guide.scene.getView().center,s.host.site.coordinate);
  assert.deepEqual(s.overlay().selectedPoint,s.host.rows[0]);
  assert.equal(s.overlay().radius,1000);
  s.guide.focusBuildings();
  assert.deepEqual(s.guide.scene.getView().center,s.host.rows[0].coordinate);
  assert.equal(s.guide.scene.getView().zoom,17);
  s.host.selectedIndex=-1;
  s.guide.scene.setView({center:[127.22,37.52]});
  s.guide.focusBuildings();
  assert.deepEqual(s.guide.scene.getView().center,[127.22,37.52]);
  s.request().onBuildingsStatus({status:'error',count:1,message:'일부 자료 실패'});
  assert.ok(s.guide.active);
  s.request().onError(Error('WebGL 연결 해제'));
  assert.ok(s.destroyed());
  assert.match(s.guide.message,/2D/);
  assert.equal(s.guide.orientation.pitch,44);
});

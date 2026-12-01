import test from 'node:test';
import assert from 'node:assert/strict';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from '../src/opening-guide/linked-map-view.js';
import {clinicSvg} from '../src/clinic-map.js';
import {mapProjection,tileMarkup} from '../src/map.js';
import {FacilityCatchment,facilityCatchmentSummary} from '../src/clinic-catchment.js';
import {catchmentGroups,catchmentSvg,createCatchmentSceneOverlay} from '../src/clinic-catchment-overlay.js';

test('candidate extents contain their real radius and use the main map tiles at desktop and phone size', () => {
  for(const point of [[127.045,37.302],[127.1028,37.3387],[127.11949,37.394709]]) {
    for(const radius of [500,1000]) {
      const circle=openingMapRadius(point,radius);
      for(const size of [{width:330,height:300},{width:1040,height:450}]) {
        const view=fitOpeningMap(circle,size);
        assert.deepEqual(revealOpeningPlace(view,point),view);
        assert.match(tileMarkup(view),/https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png/);
        assert.ok(circle.points.every(([x,y])=>x>view.x && x<view.x+view.w && y>view.y && y<view.y+view.w*view.ratio));
        const next=revealOpeningPlace(view,[127,37]);
        assert.equal(next.w,view.w);
        assert.ok(Math.abs(mapProjection.toLL(next.x+next.w/2,next.y+next.w*next.ratio/2)[1]-37)<1e-8);
      }
    }
  }
  assert.equal(openingMapRadius(null,500),null);
  assert.equal(fitOpeningMap(null,{width:360,height:300}),null);
});

test('institutions sharing a map point stay individually selectable when base tiles are absent', () => {
  const coordinate=[127.11949,37.394709];
  const view=fitOpeningMap(openingMapRadius(coordinate,500),{width:360,height:300});
  const rows=['clinic','koreanClinic','hospital','koreanHospital'].map(kind=>({kind,coordinate,name:kind}));
  const {groups,markup}=clinicSvg({active:true,points:rows},view,mapProjection);
  assert.deepEqual(groups[0].rows,rows);
  assert.match(markup,/data-clinic-group="0"/);
});

test('only the current clinic and radius can receive an apartment result; failures allow retry',async()=>{
  const pending=[], painted=[];
  const load=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));
  const model=new FacilityCatchment(()=>painted.push(model.state.result),load,(_data,center,radiusM)=>({center,radiusM,complexes:[]}));
  const first={name:'첫 의원',kind:'clinic',coordinate:[127.11,37.4]};
  const next={name:'다음 한의원',kind:'koreanClinic',coordinate:[127.13,37.4]};
  const a=model.select(first,500), b=model.select(next,500), c=model.select(next,1000);
  pending[0].resolve({});pending[1].resolve({});await Promise.all([a,b]);
  assert.equal(painted.length,0);assert.equal(model.state.loading,true);
  pending[2].reject(Error());await c;
  assert.match(facilityCatchmentSummary(model.state),/다음 한의원 중심 직선 1km.*불러오지 못/);
  const retry=model.select(next,1000,true);pending[3].resolve({});await retry;
  assert.deepEqual(model.state.result.center,next.coordinate);assert.equal(model.state.result.radiusM,1000);
  assert.match(facilityCatchmentSummary(model.state),/자료 없음/);
  const d=model.select(first,500);model.select(null,500);pending[4].resolve({});await d;
  assert.equal(model.state,null);
});

test('coincident complexes have one safe SVG marker and retain individual counts and missing data',()=>{
  const center=[127.111,37.4], coordinate=[127.112,37.4];
  const state={name:'의원',center,radiusM:500,result:{status:'partial',households:321,missingCount:1,
    complexes:[{name:'A<단지>',households:321,distanceM:90,coordinate},{name:'B단지',households:null,distanceM:90,coordinate}]}};
  const view=fitOpeningMap(openingMapRadius(center,500),{width:640,height:360});
  const markup=catchmentSvg(state,view,mapProjection);
  assert.equal(catchmentGroups(state).length,1);
  assert.equal(markup.match(/data-catchment-pin=/g)?.length,1);
  assert.match(markup,/class="catchment-ring"/);assert.match(markup,/A&lt;단지&gt; · 321세대/);assert.match(markup,/B단지 · 세대수 미확인/);
  assert.match(facilityCatchmentSummary(state),/의원 중심 직선 500m · 배후 아파트 등록 321세대 · 단지 2곳 중 1곳 세대수 확인 · 부분 집계/);
  assert.match(facilityCatchmentSummary({...state,result:{...state.result,households:null,missingCount:2}}),/등록 세대수 미확인 · 단지 2곳 중 0곳 세대수 확인 · 부분 집계/);
  assert.match(facilityCatchmentSummary({...state,result:{status:'available',households:0,complexes:[]}}),/0세대 · 단지 0곳/);
  assert.equal(catchmentSvg(null,view,mapProjection),'');
});

test('3D catchment updates its actual ring and pins then removes them on deselection',t=>{
  const elements=[];let geo,selected,removed=0;
  const previous=globalThis.document;
  globalThis.document={createElement(){const el={setAttribute(){},addEventListener(event,fn){this[event]=fn;}};elements.push(el);return el;}};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  const map={getSource:()=>geo ? {setData(data){geo=data;}} : null,addSource:(_id,source)=>{geo=source.data;},addLayer(){}};
  class Marker {
    setLngLat(){return this;} addTo(){return this;} remove(){removed++;}
  }
  const overlay=createCatchmentSceneOverlay(map,Marker,{onSelect:group=>{selected=group;}});
  const center=[127.1,37.4],row={name:'가단지',coordinate:center,households:12,distanceM:0};
  const state={center,radiusM:500,result:{complexes:[row]}};
  overlay.update(state);assert.equal(geo.features[0].geometry.coordinates[0].length,65);
  assert.equal(elements.length,1);elements[0].click({stopPropagation(){}});assert.deepEqual(selected,[row]);
  overlay.update({...state});assert.equal(elements.length,1);
  overlay.update(null);assert.equal(removed,1);assert.equal(geo.features.length,0);
});

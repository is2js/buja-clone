import test from 'node:test';
import assert from 'node:assert/strict';
import { clinicGroups, clinicSvg, clinicRadiusRing } from '../src/clinic-map.js';
import { createClinicSceneOverlay } from '../src/clinic-map-scene.js';
import { createMapController, mapProjection } from '../src/map.js';
import { distanceMeters } from '../src/walking.js';

const center = [127.07,37.35];
const [cx,cy] = mapProjection.toXY(...center);
const view = {x:cx-4.4,y:cy-4.4,w:8.8,ratio:1,pixelWidth:440};
const facility = (id, coord, kind='koreanClinic') => ({id,coordinate:coord,kind,name:id});
const profile = {width:440,height:440,bounds:[127,37.3,127.2,37.4],project:([x,y])=>({x:(x-127)*1000,y:(y-37.3)*1000})};

test('shared map grid leaves unlocated rows out and retains exact-coordinate ties',()=>{
  const rows = [facility('a',center),facility('b',center,'pharmacy'),facility('c',null)];
  const [group] = clinicGroups(rows,profile);
  assert.equal(group.zoomable,false);
  assert.equal(group.style,'cluster');
  assert.deepEqual(group.rows.map(r=>r.id),['a','b']);
  assert.match(group.label,/같은 좌표.*2곳/);
  const nearby = facility('c',[127.071,37.35]);
  assert.equal(clinicGroups([...rows,nearby],profile)[0].zoomable,true);
  assert.equal(clinicGroups([...rows,nearby],{...profile,near:true})[0].zoomable,false);
});

test('map ring uses physical distance at any latitude and SVG names are escaped',()=>{
  for (const radius of [300,500,1000]) {
    const ring = clinicRadiusRing(center,radius);
    assert.deepEqual(ring[0],ring.at(-1));
    for(const vertex of ring) assert.ok(Math.abs(distanceMeters(center,vertex)-radius)<.01);
  }
  const state={active:true,points:[facility('<a & b>',center)],radius:500,
    activeCandidateId:'A',candidates:[{id:'A',name:'병 <원>',coordinate:center}]};
  const {markup,groups} = clinicSvg(state,view,mapProjection);
  assert.equal(groups.length,1);
  assert.match(markup,/class="clinic-radius"/);
  assert.match(markup,/data-clinic-candidate="A"/);
  assert.match(markup,/&lt;a &amp; b&gt;/);
  assert.ok(!markup.includes('병 <원>'));
  assert.equal(clinicSvg({...state,active:false},view,mapProjection).markup,'');
});

test('2D on-map assignment has precedence over the facility or region under the cursor',()=>{
  const root = {getBoundingClientRect:()=>({left:0,top:0,width:440,height:440})};
  const target = {closest:selector=> selector==='[data-clinic-group]' ? {dataset:{clinicGroup:0}} : null};
  const records = [facility('clinic',center)];
  const app = {...createMapController(),clinicActive:true,clinicPicking:true,mapView:view,mapDataMode:'real',
    clinicMarkerGroups:[{coordinate:center,rows:records,zoomable:false}]};
  let picked,details;
  app.clinicPickPoint=p=>{picked=p;};
  app.clinicViewFacilities=(rows,pinned)=>{details={rows,pinned};};
  const event={currentTarget:root,target,clientX:220,clientY:220};
  app.onMapClick(event);
  assert.ok(distanceMeters(center,picked)<.001); assert.equal(details,undefined);
  app.clinicPicking='';
  app.onClinicMapHover({...event,type:'focusin'});
  assert.deepEqual(details,{rows:records,pinned:false});
  app.onMapClick(event); assert.deepEqual(details,{rows:records,pinned:true});
});

test('3D marker focus, pinned details, walking and candidate picking share one explicit interaction', t=>{
  const drawn = new Set(), handlers = new Map(), sources = new Map();
  const createElement = () => ({
    events:{}, setAttribute(){}, appendChild(){}, addEventListener(type,fn){this.events[type]=fn;},
  });
  const previous = globalThis.document;
  globalThis.document = {createElement};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
  class Marker {
    constructor({element}){this.element=element;}
    setLngLat(p){this.point=p;return this;}
    addTo(){drawn.add(this);return this;}
    remove(){drawn.delete(this);}
  }
  const map={on:(e,fn)=>handlers.set(e,fn),off:e=>handlers.delete(e),
    getContainer:()=>({clientWidth:440,clientHeight:440}),
    getBounds:()=>({getWest:()=>127,getEast:()=>128,getSouth:()=>37,getNorth:()=>38}),
    getZoom:()=>16, project:()=>({x:220,y:220}),
    addLayer(){},getSource:id=>sources.get(id),
    addSource:(id,spec)=>sources.set(id,{data:spec.data,setData(data){this.data=data;}}),
  };
  const calls=[],items=[facility('하나한의원',center),facility('함께약국',center,'pharmacy')];
  let walking=false;
  const layer=createClinicSceneOverlay(map,Marker,{onInspect:(rows,pin)=>calls.push([rows,pin]),
    onCandidate:id=>calls.push(id),onPick:p=>calls.push(['candidate',p]),isWalkPicking:()=>walking,
    onWalkPoint:p=>calls.push(['walk',p])});
  const state={active:true,points:items,candidates:[{id:'A',name:'후보 건물',coordinate:center}],radius:500,activeCandidateId:'A'};
  layer.setState(state);
  assert.equal(drawn.size,2);
  const [group,candidate]=[...drawn].map(m=>m.element);
  const click={stopPropagation(){}};
  group.events.focus(); assert.deepEqual(calls.at(-1),[items,false]);
  group.events.click(click); assert.deepEqual(calls.at(-1),[items,true]);
  candidate.events.click(click);assert.equal(calls.at(-1),'A');
  layer.setState({...state,picking:true});
  group.events.click(click);assert.deepEqual(calls.at(-1),['candidate',center]);
  walking=true;
  group.events.click(click);assert.deepEqual(calls.at(-1),['walk',center]);
  layer.setState({active:false});
  assert.equal(drawn.size,0);assert.equal(sources.get('clinic-radius').data.features.length,0);
  layer.destroy();assert.equal(handlers.size,0);
});

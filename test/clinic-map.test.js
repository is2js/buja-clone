import test from 'node:test';
import assert from 'node:assert/strict';
import { clinicGroups, clinicSvg, clinicRadiusRing, clinicDirectionsUrl } from '../src/clinic-map.js';
import { createClinicSceneOverlay } from '../src/clinic-map-scene.js';
import { createClinicController } from '../src/clinic-ui.js';
import { metroFeatures, metroSvg, visibleMetroStations } from '../src/clinic-metro-map.js';
import { createMapController, mapProjection } from '../src/map.js';
import { distanceMeters } from '../src/walking.js';
import {isRecentClinicOpening} from '../src/clinic-marker-label.js';
import {clinicReportAsOf,clinicReportYear,dateInClinicReport} from '../src/clinic-report-period.js';

const currentOpening=clinicReportYear+'-01-01';
const currentMonth=clinicReportYear.slice(-2)+'. 01';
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

test('field markers distinguish the four clinical types and exclude dental and unrelated rows before clustering',()=>{
  const kinds=['clinic','koreanClinic','koreanHospital','hospital','pharmacy'];
  const singles=kinds.map(kind=>clinicGroups([facility(kind,center,kind)],profile)[0]);
  assert.deepEqual(singles.map(g=>g.symbol),['의','한','한방','양방','약']);
  assert.equal(new Set(singles.map(g=>g.style)).size,5);
  const rows=[facility('의원',center,'clinic'),facility('치과의원',center,'dentalClinic'),
    {...facility('치과병원',center,'hospital'),typeLabel:'치과병원'},facility('보건소',center,'other')];
  const [group]=clinicGroups(rows,profile);
  assert.equal(group.symbol,'의');
  assert.deepEqual(group.rows.map(row=>row.id),['의원']);
});

test('NEW uses the released reporting period and is restricted to clinics and Korean clinics',()=>{
  for (const kind of ['clinic','koreanClinic']) {
    for (const date of [currentOpening,clinicReportAsOf]) assert.equal(isRecentClinicOpening({kind,openedOn:date}),true);
    for (const date of [null,(Number(clinicReportYear)-1)+'-12-31',(Number(clinicReportYear)+1)+'-01-01',
      clinicReportYear+'-04-31',clinicReportYear+'-13-01']) assert.equal(isRecentClinicOpening({kind,openedOn:date}),false);
  }
  for (const kind of ['pharmacy','hospital','koreanHospital','dentalClinic']) assert.equal(isRecentClinicOpening({kind,openedOn:currentOpening}),false);
  assert.equal(isRecentClinicOpening({kind:'clinic',typeLabel:'치과의원',openedOn:currentOpening}),false);
});

test('a new reporting year starts on Jan 1 and stops at the last published check, including leap days',()=>{
  assert.equal(dateInClinicReport('2026-12-02','2026-12-02'),true);
  assert.equal(dateInClinicReport('2026-12-03','2026-12-02'),false);
  assert.equal(dateInClinicReport('2026-12-31','2027-01-01'),false);
  assert.equal(dateInClinicReport('2027-01-01','2027-01-01'),true);
  assert.equal(dateInClinicReport('2027-01-02','2027-01-01'),false);
  assert.equal(dateInClinicReport('2028-02-29','2028-03-01'),true);
  for (const [date,asOf] of [['2027-02-29','2027-03-01'],['2027-01-01','2027-02-29'],[null,'2027-01-01'],
    ['2027-1-1','2027-01-01'],['2027-01-01',null]]) assert.equal(dateInClinicReport(date,asOf),false);
});

test('facility previews use the registered month for each row and keep grouped marker actions',()=>{
  const rows=[
    {...facility('한결한의원',center),openedOn:currentOpening},
    facility('동네의원',center,'clinic'),
    facility('열린약국',center,'pharmacy'),
    facility('나무한방병원',center,'koreanHospital'),
  ];
  const [single]=clinicGroups(rows.slice(0,1),profile);
  assert.equal(single.label,'한결한의원 · 개설 '+currentMonth+' · NEW');
  assert.match(clinicSvg({active:true,points:rows.slice(0,1)},view,mapProjection).markup,/clinic-new-flag/);
  const expected='한결한의원 · 개설 '+currentMonth+' · NEW\n동네의원 · 개설일 미상\n열린약국 · 약국\n외 1곳';
  const {markup,groups}=clinicSvg({active:true,points:rows},view,mapProjection);
  assert.equal(groups[0].preview,expected);
  assert.doesNotMatch(markup,/clinic-new-flag/);
  assert.match(groups[0].label,/4곳 · 목록 보기/);
  assert.ok(markup.includes('data-clinic-preview="'+expected+'"'));
});

test('external directions preserve the registered point and encode the place name as one URL segment',()=>{
  const url=new URL(clinicDirectionsUrl({name:'한/의원 1&2',coordinate:center}));
  assert.equal(url.origin,'https://map.kakao.com');
  assert.deepEqual(url.pathname.split('/').slice(1,3),['link','to']);
  assert.equal(decodeURIComponent(url.pathname.split('/')[3]),'한/의원 1&2,37.35,127.07');
  assert.equal(clinicDirectionsUrl({name:'좌표 누락',coordinate:null}),'');
});

test('closed registrations remain selectable history and share their marker with a subsequent new registration',()=>{
  const closed={...facility('폐업한 기관',center),openedOn:'2026-01-05',closedOn:'2026-06-03'};
  const active={...facility('신규 기관',center),openedOn:currentOpening};
  assert.equal(isRecentClinicOpening(closed),false);
  const only=clinicSvg({active:true,points:[closed]},view,mapProjection);
  assert.match(only.markup,/class="clinic-map-symbol clinic-korean-clinic is-closed"/);
  assert.match(only.groups[0].preview,/폐업일 26\. 06/);
  assert.doesNotMatch(only.markup,/NEW/);
  const mixed=clinicSvg({active:true,points:[...Array.from({length:3},(_,i)=>facility('기존'+i,center)),closed,active]},view,mapProjection);
  assert.equal(mixed.groups.length,1);
  assert.equal(mixed.groups[0].zoomable,false);
  assert.match(mixed.markup,/clinic-opening-ring/);
  assert.match(mixed.markup,/clinic-closure-mark/);
  assert.ok(mixed.groups[0].preview.includes('신규 기관 · 개설 '+currentMonth+' · NEW'));
  assert.match(mixed.groups[0].preview,/폐업한 기관 · 폐업일 26\. 06/);
});

test('subway positions stay usable without route geometry and the bundled overlay prefers Suin–Bundang at wide zoom',()=>{
  const regular={name:'다른역',id:'1',coordinate:center,lines:[{id:'s1',name:'1호선',color:'#234567'}]};
  const transfer={name:'미금',id:'2',coordinate:center,lines:[{id:'red',name:'신분당선',color:'#cc3618'},{id:'bundang',name:'수인분당선',color:'#ffcc00'}]};
  const stations=visibleMetroStations([regular,transfer],profile);
  assert.equal(stations.length,1);
  assert.equal(stations[0].station.id,'2');
  assert.equal(stations[0].color,'#ffcc00');
  assert.equal(stations[0].label,'미금역 · 신분당선 · 수인분당선 · 환승');
  const transit={stations:[transfer],segments:[]};
  const svg=metroSvg(transit,view,mapProjection);
  assert.match(svg.stops,/data-clinic-metro="2"/);
  assert.match(svg.stops,/<rect class="metro-hit metro-label-hit" x="0" y="-10" width="47" height="20"\/><text class="clinic-metro-name"/);
  assert.equal(svg.routes,'');
  assert.deepEqual(metroSvg(null,view,mapProjection),{routes:'',stops:''});
  const coordinates=[center,[127.071,37.35]];
  const segments=[{lineId:'bundang',name:'수인분당선',color:'#ffcc00',coordinates},{coordinates:[center,null]}];
  assert.deepEqual(metroFeatures(segments).features.map(f=>f.geometry.coordinates),[coordinates]);
  assert.match(metroSvg({...transit,segments},view,mapProjection).routes,/<polyline[^>]+stroke="#ffcc00"/);
});

test('adjacent stations have distinct label hit rectangles and keep both dot targets',()=>{
  const a={id:'A',name:'미금',coordinate:[100,36],lines:[{name:'수인분당선'}]};
  const b={id:'B',name:'옆역',coordinate:[127,36],lines:[{name:'2호선'}]};
  const [first,second]=visibleMetroStations([b,a],{width:240,height:100,project:([x,y])=>({x,y})});
  assert.equal(first.station.id,'A');
  assert.equal(first.showLabel,true);
  assert.equal(first.flip,true);
  assert.equal(second.station.id,'B');
  assert.equal(second.showLabel,true);
  assert.equal(second.flip,false);
  assert.ok(first.x+12<second.x);
  assert.ok(first.x-first.labelWidth>=0 && second.x+second.labelWidth<=240);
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

const fieldDongs = ['구미동', '금곡동'].map((name, index) => ({
  code: 'legal:test-' + index, name, kind: 'legal', guCode: '41135', area: '41',
  bbox: [cx + index * 15, cy, 15, 15], path: 'M0,0L1,1Z',
}));

function fieldMap(selectedDong, width) {
  return Object.assign(createClinicController(), createMapController(), {
    tab: 'map', area: '41', selectedCity: '4113', selectedGu: '41135', selectedDong,
    clinicActive: true, mapDataMode: 'real', boundaryMode: 'legal',
    mapView: {...view, w: width}, renderMap() {},
    data: {legalByCode: Object.fromEntries(fieldDongs.map(dong => [dong.code, dong]))},
    clinicMarkerGroups: ['하나한의원', '둘한의원'].map(id => ({
      coordinate: center, rows: [facility(id, center)], zoomable: false,
    })),
  });
}

function clickMapElement(app, selector, dataset) {
  app.onMapClick({target: {closest: query => query === selector ? {dataset} : null}});
}

test('2D field survey keeps the same camera and dong after pinning a clinic and tapping nearby boundaries', () => {
  const [current, adjacent] = fieldDongs;
  const app = fieldMap(current.code, 2);
  const camera = {...app.mapView};
  clickMapElement(app, '[data-clinic-group]', {clinicGroup: '0'});
  assert.equal(app.clinicPinned, true);
  assert.equal(app.clinicCard[0].name, '하나한의원');
  for (const dong of [current, adjacent, adjacent]) {
    clickMapElement(app, '[data-code], [data-sido]', {code: dong.code});
    assert.equal(app.clinicCard, null);
    assert.equal(app.clinicPinned, false);
    assert.equal(app.selectedDong, current.code);
    assert.deepEqual(app.mapView, camera);
  }
});

test('choosing a nearby cluster deliberately zooms and clears the previous facility card', () => {
  const app = fieldMap(fieldDongs[0].code, 16);
  clickMapElement(app, '[data-clinic-group]', {clinicGroup:'0'});
  const width = app.mapView.w;
  app.clinicMarkerGroups[1].zoomable = true;
  clickMapElement(app, '[data-clinic-group]', {clinicGroup:'1'});
  assert.equal(app.clinicCard, null);
  assert.ok(app.mapView.w < width);
  assert.equal(app.selectedDong, fieldDongs[0].code);
});

test('street-level background taps leave the survey in place even without a selected dong', () => {
  const app = fieldMap('', 2);
  const camera = {...app.mapView};
  clickMapElement(app, '[data-code], [data-sido]', {code: fieldDongs[0].code});
  assert.equal(app.selectedDong, '');
  assert.deepEqual(app.mapView, camera);
});

test('at overview scale one background tap dismisses the pinned station and the next can select a dong', () => {
  const app = fieldMap('', 400);
  const camera = {...app.mapView};
  const station = {id: 'M', name: '미금', coordinate: center, lines: []};
  app.clinicMetro = {stations: [station], segments: []};
  clickMapElement(app, '[data-clinic-group]', {clinicGroup: '0'});
  clickMapElement(app, '[data-clinic-group]', {clinicGroup: '1'});
  assert.equal(app.clinicCard[0].name, '둘한의원');
  clickMapElement(app, '[data-clinic-metro]', {clinicMetro: 'M'});
  assert.equal(app.clinicStationCard, station);
  assert.equal(app.clinicCard, null);
  clickMapElement(app, '[data-code], [data-sido]', {code: fieldDongs[0].code});
  assert.equal(app.clinicStationCard, null);
  assert.equal(app.selectedDong, '');
  assert.deepEqual(app.mapView, camera);
  clickMapElement(app, '[data-code], [data-sido]', {code: fieldDongs[0].code});
  assert.equal(app.selectedDong, fieldDongs[0].code);
  assert.notDeepEqual(app.mapView, camera);
});

test('3D marker focus, pinned details, walking and candidate picking share one explicit interaction', t=>{
  const drawn = new Set(), handlers = new Map(), sources = new Map();
  const createElement = () => ({
    events:{}, attrs:{}, style:{setProperty(){}}, setAttribute(key,value){this.attrs[key]=value;}, appendChild(){}, addEventListener(type,fn){this.events[type]=fn;},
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
  const calls=[],items=[{...facility('하나한의원',center),openedOn:currentOpening},facility('함께약국',center,'pharmacy')];
  let walking=false, clearedBuildingHovers=0;
  const layer=createClinicSceneOverlay(map,Marker,{onInspect:(rows,pin)=>calls.push([rows,pin]),
    onCandidate:id=>calls.push(id),onStation:s=>calls.push(['station',s.id]),onPick:p=>calls.push(['candidate',p]),isWalkPicking:()=>walking,
    onWalkPoint:p=>calls.push(['walk',p]),onFacilityPreview:()=>clearedBuildingHovers++});
  const state={active:true,points:items,candidates:[{id:'A',name:'후보 건물',coordinate:center}],radius:500,activeCandidateId:'A'};
  layer.setState(state);
  assert.equal(drawn.size,2);
  const [group,candidate]=[...drawn].map(m=>m.element);
  assert.equal(group.attrs['data-clinic-preview'],'하나한의원 · 개설 '+currentMonth+' · NEW\n함께약국 · 약국');
  assert.equal(candidate.attrs['data-clinic-preview'],undefined);
  layer.setState({...state,candidates:state.candidates.map(c=>({...c,coordinate:[...c.coordinate]}))});
  assert.equal([...drawn][0].element,group);
  const click={stopPropagation(){}};
  group.events.focus(); assert.deepEqual(calls.at(-1),[items,false]);
  assert.equal(clearedBuildingHovers,1);
  group.events.pointerenter({pointerType:'mouse'}); assert.equal(clearedBuildingHovers,2);
  let stopped=0;
  for (const buttons of [0,1]) group.events.mousemove({buttons,stopPropagation(){stopped++;}});
  assert.equal(stopped,1);
  group.events.pointerleave(); assert.deepEqual(calls.at(-1),[[],false]);
  group.events.click(click); assert.deepEqual(calls.at(-1),[items,true]);
  candidate.events.click(click);assert.equal(calls.at(-1),'A');
  layer.setState({...state,picking:true});
  group.events.click(click);assert.deepEqual(calls.at(-1),['candidate',center]);
  walking=true;
  group.events.click(click);assert.deepEqual(calls.at(-1),['walk',center]);
  walking=false;
  const station={id:'M',name:'미금역',coordinate:center,lines:[{id:'bundang',name:'수인분당선',color:'#ffcc00'}]};
  const segment={lineId:'bundang',name:'수인분당선',color:'#ffcc00',coordinates:[center,[127.071,37.35]]};
  layer.setState({...state,transit:{stations:[station],segments:[segment]}});
  const metro=[...drawn].find(m=>m.element.className.includes('clinic-metro-dot'));
  metro.element.events.click(click);assert.deepEqual(calls.at(-1),['station','M']);
  assert.equal(sources.get('clinic-metro-lines').data.features.length,1);
  layer.setState({active:false});
  assert.equal(drawn.size,0);assert.equal(sources.get('clinic-radius').data.features.length,0);
  assert.equal(sources.get('clinic-metro-lines').data.features.length,0);
  layer.destroy();assert.equal(handlers.size,0);
});

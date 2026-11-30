import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createClinicController } from '../src/clinic-ui.js';
import { makeCandidate } from '../src/clinic-notebook.js';

const candidate = (id, coordinate) => makeCandidate(id, coordinate, '후보 '+id, '41135');
const center = [127.12, 37.35];
const controller = () => Object.assign(createClinicController(), {
  renderMap() {}, scheduleClinicView() {}, clinicSave() {},
  $refs: {}, $nextTick: async callback => callback?.(),
  area: '41', selectedCity: '4113', mapDataMode: 'real', tab: 'map',
});
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('filtering the subway map retains transfer names and the candidate route uses the nearest station across all lines', () => {
  const c=controller(), destination=candidate('B',center);
  destination.name='개인 점포 메모';
  const yellow={id:'SB',name:'수인분당선'}, red={id:'DX',name:'신분당선'};
  const near={id:'a',name:'미금',coordinate:center,lines:[yellow,red]};
  const other={id:'b',name:'오리',coordinate:[127.11,37.34],lines:[yellow]};
  c.clinicMetro={stations:[near,other],segments:[{lineId:'DX'},{lineId:'SB'}]};
  c.clinicSetMetroLine('DX');
  assert.deepEqual(c.clinicTransitOverlay.stations,[near]);
  assert.deepEqual(c.clinicTransitOverlay.segments,[{lineId:'DX'}]);
  assert.match(c.clinicStationSummary(destination),/미금역.*수인분당선.*신분당선.*0m/);
  const url=decodeURIComponent(c.clinicStationWalkUrl(destination));
  assert.ok(url.startsWith('https://map.kakao.com/link/by/walk/미금역,37.35,127.12/'));
  assert.ok(!url.includes(destination.name));
  c.clinicToggleMetro();
  assert.equal(c.clinicTransitOverlay,null);
});

test('quick-switching specialties resets incompatible filters and keeps pharmacies opt-in', () => {
  const c=controller();
  assert.deepEqual(new Set(Object.keys(c.clinicKinds)), new Set(['clinic','koreanClinic','hospital','koreanHospital']));
  c.clinicFilter='재활의학과';
  c.clinicNameQuery='검색 중';
  c.clinicOnlyKind=false;
  c.clinicSetKind('hospital');
  assert.equal(c.clinicKind,'hospital');
  assert.equal(c.clinicOnlyKind,true);
  assert.equal(c.clinicFilter,'');
  assert.equal(c.clinicNameQuery,'');
  assert.equal(c.clinicMatches({kind:'hospital',typeLabel:'정신병원'}, false),true);
  assert.equal(c.clinicMatches({kind:'hospital',typeLabel:'치과병원'}, false),false);
  assert.equal(c.clinicMatches({kind:'dentalClinic'}, false),false);
  assert.equal(c.clinicMatches({kind:'koreanHospital'}, true),false);
  for (const list of [true,false]) assert.equal(c.clinicMatches({kind:'pharmacy'},list),false);
  c.clinicTogglePharmacies();
  for (const list of [true,false]) assert.equal(c.clinicMatches({kind:'pharmacy'},list),true);
  c.clinicSetKind('dentalClinic');
  assert.equal(c.clinicKind,'hospital');
});

test('field search respects administrative vs legal dong and resolves the selected cross-province result', async () => {
  const c=controller();
  const area = (name,kind,code,guCode,province,full) => ({name,kind,code,guCode,area:province,full});
  const legal=area('구미동','legal','legal:4113511400','41135','41','경기 성남시 분당구 구미동');
  const mapped=area('구미1동','dong','4113566500','41135','41','경기 성남시 분당구 구미1동');
  const outside=area('구미동','legal','other','47190','47','경북 구미동');
  c.data={legalRegions:[outside,legal],regionList:[mapped]};
  c.area='11'; c.boundaryMode='legal'; c.clinicSearch=' 분당구 구미 ';
  assert.deepEqual(c.clinicSearchResults,[legal]);
  c.boundaryMode='admin';
  assert.deepEqual(c.clinicSearchResults,[mapped]);
  c.clearCategoryDetails=()=>{};
  c.focusDong=code=>{c.selectedDong=code;};
  await c.clinicChooseDong(mapped);
  assert.equal(c.area,'41'); assert.equal(c.selectedDong,mapped.code);
  assert.equal(c.clinicPanel,'동네'); assert.equal(c.clinicSearch,'');
});

test('nearest station keeps zero distance, line labels and a result outside the candidate radius', () => {
  const c=controller();
  const row=candidate('A',center);
  const point=(name,coordinate,lines) => ({id:name,name,coordinate,lines:lines.map(name=>({name}))});
  c.clinicMetro={stations:[point('먼역',[127.23,37.35],['A선']),point('환승역',center,['B선','C선'])]};
  assert.equal(c.clinicNearestStation(row).meters,0);
  assert.match(c.clinicStationSummary(row),/환승역.*B선.*C선.*0m/);
  const far=candidate('B',[127.31,37.35]);
  c.clinicRadius=300;
  assert.ok(c.clinicNearestStation(far).meters>c.clinicRadius);
  assert.match(c.clinicStationSummary(far),/먼역.*직선.*km/);
  c.clinicMetro=null;c.clinicMetroState='error';
  assert.match(c.clinicStationSummary(row),/실패/);
});

test('selecting a restored pin or confirming an import starts the comparison in the correct panel', () => {
  const c=controller();
  c.clinicActive=true;c.clinicState='ready';
  c.clinicCandidates=[candidate('A',center)];
  const comparisons=[];
  c.clinicCompare=function(){if(this.clinicPanel==='비교')comparisons.push(this.clinicSelectedId);};
  c.clinicSelectCandidate('A');
  assert.deepEqual(comparisons,['A']);
  c.clinicPanel='현장';
  c.clinicImport={version:1,radius:500,candidates:[candidate('C',[127.13,37.35])]};
  c.clinicConfirmImport();
  assert.deepEqual(comparisons,['A','C']);
  assert.equal(c.clinicPanel,'비교');
});

test('reopening a candidate separates usable medical counts, delayed transit, retry and superseded radius', async t => {
  const c=controller(), requests=[];
  c.mapApartments=true;c.mapGtx=true;
  const a=candidate('A',center);
  c.clinicCandidates=[a];c.clinicSelectedId='A';
  const access=deferred();
  let failTransit=true;
  const file='qa-workflow';
  const bounds=[127.11,37.34,127.13,37.36];
  const meta={sources:{facilities:{status:'available'},shops:{status:'available'}},
    shards:[{file:file+'-ok',bounds},{file:file+'-missing',bounds}],shopShards:[],shopCategories:[]};
  const clinic = (id,coordinate)=>({id,name:id,kind:'koreanClinic',coordinate});
  t.mock.method(globalThis,'fetch',async url=>{
    const key=String(url).split('/').at(-1);requests.push(key);
    if(key==='index.json')return Response.json(meta);
    if(key==='clinic-metro.json')return Response.json({stations:[{name:'시범역',coordinate:center,lines:[{name:'시험선'}]}],segments:[]});
    if(key===file+'-ok')return Response.json([clinic('A의원',center),clinic('B의원',[127.126,37.35])]);
    if(key==='context.json' || key==='context-public.json'){
      await access.promise;
      if(!failTransit)return Response.json({sources:{bus:{status:'ready'},parking:{status:'partial'}},points:[]});
    }
    return new Response(null,{status:503});
  });
  await c.toggleClinic();
  assert.equal(c.clinicActive,true);assert.equal(c.mapApartments,false);assert.equal(c.mapGtx,false);
  assert.ok(!requests.includes('context.json'));
  c.clinicPanel='비교';c.clinicRadius=1000;
  const active=c.clinicCompare();
  await tick();
  assert.match(c.clinicCount(a,'koreanClinic'),/2곳.*조회 실패/);
  assert.match(c.clinicAccess(a,'bus'),/조회 중/);
  c.clinicRadius=300;
  const latest=c.clinicCompare();
  access.resolve();
  await Promise.all([active,latest]);
  assert.match(c.clinicCount(a,'koreanClinic'),/1곳.*조회 실패/);
  assert.match(c.clinicAccess(a,'bus'),/실패/);
  failTransit=false;
  await c.clinicCompare();
  assert.match(c.clinicAccess(a,'bus'),/0곳/);
  assert.match(c.clinicAccess(a,'parking'),/일부/);
  await c.toggleClinic();
  assert.equal(c.clinicActive,false);
  assert.equal(c.mapApartments,true);assert.equal(c.mapGtx,true);
});

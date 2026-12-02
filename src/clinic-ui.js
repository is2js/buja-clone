import { CLINIC_KINDS, FACILITY_LABELS, COSTS, STATUS, SLOTS, RADII, NOTEBOOK_KEY, checkedNotebook, makeCandidate, outstanding, visibleChecks, validCoordinate, costValue, isFieldFacility } from './clinic-notebook.js';
import { clinicMapTools } from './clinic-map.js';
import {defaultRadius,radiusLabel} from './opening-guide/radii.js';
import { FacilityCatchment, facilityCatchmentSummary } from './clinic-catchment.js';
import { catchmentGroupLabel } from './clinic-catchment-overlay.js';
import { facilityFreshness, clinicPermitGuide, CLINIC_VERIFY_URL } from './clinic-freshness.js';
import { clinicJson, regionKey, districtAt, isPilotDistrict, viewportBounds, radiusBounds, contains, readShards, compareAt, countLabel, nearbyRows } from './clinic-data.js';
import { mapProjection, viewRatio, viewPixelWidth } from './map.js';
import { distanceMeters, isWalkingCoverage } from './walking.js';
import {currentClinicFacilities} from './clinic-lifecycle.js';

export function createClinicController() {
  let core=null, context=null, regions={}, addressOnly=[], dataRequest=0, viewRequest=0, comparisonRequest=0, timer, storageListener;
  let contextPending=null, previousLayers=null;
  let metroPending=null, catchment=null;
  const metroOverlays=new Map();
  const immutable = values=>Object.freeze(values);
  return {
    ...clinicMapTools,
    clinicActive:false, clinicPanel:'동네', clinicKind:'koreanClinic', clinicFilter:'', clinicRadius:defaultRadius, clinicPicking:'',
    clinicCandidates:[], clinicSelectedId:'', clinicComparisons:{}, clinicCompareBusy:false,
    clinicMapRows:immutable([]), clinicCard:null, clinicPinned:false, clinicNotice:'', clinicViewNotice:'',
    clinicCatchment:null, clinicCatchmentPlace:null, clinicCatchmentPin:'',
    clinicState:'idle', clinicFailed:[], clinicSources:{}, clinicRevision:0, clinicImport:null, clinicDelete:'',
    clinicListLimit:20, clinicAccessLimit:20, clinicOnlyKind:true, clinicShowPharmacies:false,
    clinicContextState:'idle', clinicSearch:'', clinicNameQuery:'', clinicFieldFilter:'전체',
    clinicMetroState:'idle', clinicShowMetro:true, clinicMetro:null, clinicMetroLine:'',
    clinicFacilityLabels:FACILITY_LABELS, clinicVerifyUrl:CLINIC_VERIFY_URL,
    clinicPermitGuide,
    clinicKinds:CLINIC_KINDS, clinicStatuses:STATUS, clinicCosts:COSTS, clinicRadii:RADII, clinicRadiusLabel:radiusLabel,
    clinicSetup() {
      try {
        const saved=localStorage.getItem('buja.clinic.kind');
        if(Object.hasOwn(CLINIC_KINDS,saved))this.clinicKind=saved;
      } catch { /* The map also works without browser storage. */ }
      try {
        const raw=localStorage.getItem(NOTEBOOK_KEY);
        if(raw) this.clinicApplyBook(checkedNotebook(JSON.parse(raw)));
      } catch { this.clinicNotice='저장된 기록을 읽지 못했습니다. 백업 파일을 가져올 수 있습니다.'; }
      storageListener=event=>{
        if(event.key!==NOTEBOOK_KEY || !event.newValue) return;
        try {this.clinicApplyBook(checkedNotebook(JSON.parse(event.newValue)));} catch { /* Keep current valid notebook. */ }
      };
      window.addEventListener('storage',storageListener);
    },
    clinicDestroy(){ clearTimeout(timer); ++dataRequest; ++viewRequest; ++comparisonRequest; catchment?.select(null); window.removeEventListener('storage',storageListener); },
    clinicApplyBook(book) {
      this.clinicCandidates=book.candidates; this.clinicRadius=book.radius;
      if(!book.candidates.some(c=>c.id===this.clinicSelectedId)) this.clinicSelectedId=book.candidates[0]?.id || '';
      this.clinicPicking=''; this.clinicDelete='';
      if(this.clinicActive) {this.clinicCompare(); if(this.clinicCatchmentPlace)this.clinicShowCatchment(this.clinicCatchmentPlace); else this.clinicRedraw();}
    },
    clinicSave() {
      try {localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(this.clinicBook()));}
      catch {this.clinicNotice='이 기기에 저장할 수 없습니다. 기록 내보내기로 보관하세요.';}
    },
    clinicBook(){ return {version:1,candidates:this.clinicCandidates,radius:this.clinicRadius}; },
    async toggleClinic() {
      this.clinicActive=!this.clinicActive; this.clinicPicking=''; this.clinicDismiss();
      if(!this.clinicActive) {
        ++viewRequest; clearTimeout(timer); this.clinicMapRows=immutable([]);
        if(previousLayers){this.mapApartments=previousLayers.apartments;this.mapGtx=previousLayers.gtx;previousLayers=null;}
        this.clinicRedraw(); return;
      }
      if(this.mapDataMode!=='real'){ this.mapDataMode='real'; this.changeMapDataMode(); }
      previousLayers={apartments:this.mapApartments,gtx:this.mapGtx};
      this.mapApartments=false;this.mapGtx=false;this.clinicShowMetro=true;
      this.clinicLoadMetro();
      this.clinicPanel='동네'; this.walkPicking=null;
      if(this.clinicState!=='ready' || this.clinicFailed.length) await this.clinicLoad();
      else {this.scheduleClinicView(); this.clinicCompare();}
    },
    async clinicLoad() {
      const request=++dataRequest; this.clinicState='loading'; this.clinicFailed=[];
      const [manifest]=await Promise.allSettled([clinicJson('core/index.json')]);
      if(request!==dataRequest)return;
      core=manifest.value || null;
      const [stats,unlocated]=await Promise.allSettled([
        core?.regionsFile ? clinicJson('core/'+core.regionsFile) : {},
        core?.unlocatedFile ? clinicJson('core/'+core.unlocatedFile) : []
      ]);
      if(request!==dataRequest)return;
      regions=stats.value || {}; addressOnly=unlocated.value || [];
      this.clinicSources=immutable({...core?.sources,...context?.sources});
      this.clinicFailed=[[manifest,'기관·인구·상권'],[stats,'동 통계'],[unlocated,'주소 목록']].filter(([j])=>j.status==='rejected').map(([,label])=>label);
      this.clinicState='ready'; this.clinicRevision++;
      this.scheduleClinicView(); this.clinicCompare();
    },
    async clinicLoadContext() {
      if(context)return context;
      if(!contextPending){
        this.clinicContextState='loading';
        contextPending=clinicJson('context.json').catch(()=>clinicJson('context-public.json')).then(value=>{
          context=value;
          this.clinicSources=immutable({...core?.sources,...value.sources});
          this.clinicRevision++;this.clinicContextState='ready';
          return value;
        }).catch(()=>{this.clinicContextState='error';return null;}).finally(()=>{contextPending=null;});
      }
      return contextPending;
    },
    get clinicFreshness(){return facilityFreshness(this.clinicSources.facilities);},
    get clinicSpecialties(){return ['koreanClinic','koreanHospital'].includes(this.clinicKind)
      ? ['침구과','한방내과','한방재활의학과','한방부인과','한방소아과']
      : ['가정의학과','내과','정형외과','재활의학과','소아청소년과','이비인후과','피부과','정신건강의학과'];},
    async clinicLoadMetro(){
      if(this.clinicMetro)return this.clinicMetro;
      if(!metroPending){
        this.clinicMetroState='loading';
        metroPending=fetch((import.meta.env?.BASE_URL || './')+'data/clinic-metro.json').then(async response=>{
          if(!response.ok)throw new Error('metro');
          const value=await response.json();
          if(!value.stations?.length || !Array.isArray(value.segments))throw new Error('metro');
          this.clinicMetro=immutable(value);this.clinicMetroState='ready';
          if(this.clinicActive)this.clinicRedraw();
          return value;
        }).catch(()=>{this.clinicMetroState='error';return null;}).finally(()=>{metroPending=null;});
      }
      return metroPending;
    },
    clinicToggleMetro(){
      this.clinicShowMetro=!this.clinicShowMetro;
      if(this.clinicShowMetro)this.clinicLoadMetro();else this.clinicCloseStation();
      this.clinicRedraw();
    },
    get clinicMetroLines(){
      const lines=new Map();
      for(const station of this.clinicMetro?.stations||[])for(const line of station.lines)lines.set(line.id,line);
      return [...lines.values()].sort((a,b)=>Number(b.name==='수인분당선')-Number(a.name==='수인분당선') || a.name.localeCompare(b.name,'ko',{numeric:true}));
    },
    get clinicTransitOverlay(){
      if(!this.clinicMetro || !this.clinicShowMetro || !this.clinicPilot)return null;
      const id=this.clinicMetroLine;
      if(!id)return this.clinicMetro;
      if(!metroOverlays.has(id)){
        metroOverlays.set(id,immutable({...this.clinicMetro,stations:this.clinicMetro.stations.filter(s=>s.lines.some(l=>l.id===id)),segments:this.clinicMetro.segments.filter(s=>s.lineId===id)}));
      }
      return metroOverlays.get(id);
    },
    clinicSetMetroLine(id){this.clinicMetroLine=id;this.clinicCloseStation();this.clinicRedraw();},
    clinicNearestStation(candidate){
      if(!candidate || !this.clinicMetro)return null;
      let closest=null;
      for(const station of this.clinicMetro.stations){
        const meters=distanceMeters(candidate.coordinate,station.coordinate);
        if(!closest || meters<closest.meters)closest={...station,meters};
      }
      return closest;
    },
    clinicStationSummary(candidate){
      const station=this.clinicNearestStation(candidate);
      return station ? station.name.replace(/역$/,'')+'역 · '+station.lines.map(l=>l.name).join('·')+' · 직선 '+this.clinicMeters(station.meters)
        : this.clinicMetroState==='error'?'역 자료 조회 실패':'역 자료 확인 중';
    },
    clinicStationWalkUrl(candidate){
      const station=this.clinicNearestStation(candidate);
      if(!station)return null;
      const [fromLon,fromLat]=station.coordinate, [toLon,toLat]=candidate.coordinate;
      return 'https://map.kakao.com/link/by/walk/'+encodeURIComponent(this.metroStationName(station))+','+fromLat+','+fromLon+'/'+encodeURIComponent('임장 후보 '+candidate.id)+','+toLat+','+toLon;
    },
    get clinicSearchResults(){
      const query=this.clinicSearch.trim().replace(/\s+/g,'');
      if(!query)return [];
      const list=this.boundaryMode==='legal' ? this.data.legalRegions : this.data.regionList;
      return (list||[]).filter(r=>['legal','dong'].includes(r.kind) && isPilotDistrict(r.guCode) && r.full?.replace(/\s+/g,'').includes(query))
        .sort((a,b)=>Number(b.name===query)-Number(a.name===query) || a.full.localeCompare(b.full,'ko')).slice(0,8);
    },
    async clinicChooseDong(region){
      if(region.area!==this.area){this.area=region.area;await this.$nextTick();}
      this.clearCategoryDetails();this.focusDong(region.code);this.clinicSearch='';this.clinicPanel='동네';
      this.$nextTick(()=>this.$refs.mapPage?.querySelector('.clinic-strip')?.scrollIntoView({block:'start'}));
    },
    get clinicViewportList(){
      const query=this.clinicNameQuery.trim();
      return this.clinicMapRows.filter(p=>p.kind===this.clinicKind && (!query || p.name.includes(query) || p.address?.includes(query)))
        .sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    },
    clinicLocateFacility(place){
      const view=this.mapView;if(!view || !place?.coordinate)return;
      const [x,y]=mapProjection.toXY(...place.coordinate), w=Math.min(view.w,6*viewPixelWidth(view)/440);
      this.mapView={...view,x:x-w/2,y:y-w*viewRatio(view)/2,w};
      this.clinicViewFacilities([place],true);
      this.$nextTick(()=>this.$refs.mapPage?.querySelector('.map-wrap')?.scrollIntoView({block:'center'}));
    },
    clinicSetKind(kind){
      if(!Object.hasOwn(CLINIC_KINDS,kind))return;
      this.clinicKind=kind;this.clinicOnlyKind=true;this.clinicFilter='';this.clinicNameQuery='';
      try{localStorage.setItem('buja.clinic.kind',kind);}catch { /* Preferences are optional. */ }
      this.clinicChangeFilter();
    },
    clinicTogglePharmacies(){this.clinicShowPharmacies=!this.clinicShowPharmacies;this.clinicChangeFilter();},
    get clinicPilot(){return this.area==='11' || (this.area==='41' && (this.selectedCity==='4113' || isPilotDistrict(this.selectedGu)));},
    get clinicDong() {return this.clinicPilot && this.selectedDong ? this.mapSelectedRegion : null;},
    get clinicStats(){void this.clinicRevision; return regions[regionKey(this.clinicDong)] || null;},
    get clinicFlow(){void this.clinicRevision; return this.clinicDong?.kind==='dong' ? context?.flowByAdmin?.[this.clinicDong.code] : null;},
    get clinicFlowRepeated(){return this.clinicFlow?.source==='gyeonggiFlow' && this.clinicFlow.period==='2025-06'
      && ['41131','41133','41135'].includes(this.clinicDong?.code?.slice(0,5));},
    get clinicAddressRows(){void this.clinicRevision;const r=this.clinicDong; if(!r)return []; const k=r.kind==='legal'?'legalCode':'adminCode';return addressOnly.filter(x=>x[k]===(r.sourceCode || r.code) && x.kind===this.clinicKind);},
    get clinicGroupCounts(){return Object.entries(CLINIC_KINDS).map(([kind,label])=>({kind,label,value:this.clinicStats?.facilities ? countLabel(this.clinicStats.facilities[kind],this.clinicSources.facilities):'자료 없음'}));},
    get clinicShopGroups(){return Object.entries(this.clinicDong?.businesses?.categories || {}).sort((a,b)=>b[1]-a[1]);},
    get clinicCurrent(){return this.clinicCandidates.find(c=>c.id===this.clinicSelectedId) || null;},
    async clinicResumeVisit(){if(this.clinicCurrent){await this.clinicFocusCandidate(this.clinicCurrent);this.clinicOpenPanel('현장');}},
    get clinicCurrentResult(){return this.clinicComparisons[this.clinicSelectedId] || null;},
    get clinicComparisonRows() {
      const rows=[
        ['문제 있음',c=>outstanding(c).problems.join(' · ')||'없음'],
        ['현장 미확인',c=>outstanding(c).missing.length+'개'],
        ['가장 가까운 지하철역',c=>this.clinicStationSummary(c)],
        ...[this.clinicKind,...Object.keys(CLINIC_KINDS).filter(k=>k!==this.clinicKind)].map(k=>[CLINIC_KINDS[k],c=>this.clinicCount(c,k)]),
        ['주변 점포',c=>this.clinicShopCount(c)],
        ...[['bus','버스정류장'],['parking','주차장']].map(([k,name])=>[name,c=>this.clinicAccess(c,k)]),
        ...COSTS.map(([k,name])=>[name,c=>this.clinicCost(c,k)])
      ];
      return rows.map(([label,read])=>({label,cells:this.clinicCandidates.map(read)}));
    },
    get clinicPermitText(){
      const type=this.clinicCurrent?.department;
      if(['hospital','koreanHospital'].includes(type))return '병원급 개설 허가 · 건물 용도와 시설 기준을 관할 시도에 확인하세요.';
      if(['koreanClinic','clinic'].includes(type))return '의원급 개설 신고 · 건축물대장과 평면도를 준비해 관할 보건소에 확인하세요.';
      return '예정 업종의 등록 절차와 건물 용도를 관할 기관에서 확인하세요.';
    },
    clinicOpenPanel(name){this.clinicPanel=name;this.clinicDelete='';if(name==='비교' && !this.clinicCurrentResult && !this.clinicCompareBusy)this.clinicCompare();this.$nextTick(()=>this.$refs.mapPage?.querySelector('.clinic-panel')?.scrollIntoView({block:'start'}));},
    clinicChooseTabCandidate(id){this.clinicSelectCandidate(id,this.clinicPanel);},
    async clinicJump(area){
      if(this.area!==area){this.area=area;await this.$nextTick();}
      if(area==='41'){const city=this.gyeonggiCities.find(c=>c.code==='4113');if(city && this.selectedCity!==city.code)this.selectCity(city);}
      const list=this.$refs.mapChoiceList;list?.focus();list?.scrollIntoView({block:'center'});
    },
    get clinicMapState(){return {active:this.clinicActive && this.tab==='map' && this.mapDataMode==='real',picking:Boolean(this.clinicPicking),points:this.clinicMapRows,transit:this.clinicTransitOverlay,
      candidates:this.clinicCandidates.map(c=>({id:c.id,name:c.name,coordinate:c.coordinate})),activeCandidateId:this.clinicSelectedId,radius:this.clinicRadius,
      selectedPoint:this.clinicCatchmentPlace,catchment:this.clinicCatchment,onCatchmentSelect:group=>this.clinicInspectApartments(group)};},
    clinicRedraw(){this.renderMap(); this.syncClinic3d?.();},
    scheduleClinicView() {
      const req=++viewRequest;clearTimeout(timer);
      const b=this.clinicViewportBounds?.() || viewportBounds(this.mapView);
      if(!this.clinicActive || this.tab!=='map' || this.mapDataMode!=='real' || !b || !core || !this.clinicPilot || b[2]-b[0]>.28) {
        this.clinicViewNotice=this.clinicPilot ? '구 또는 동을 선택하거나 확대하면 의료기관이 표시됩니다.' : '서울 또는 경기 성남시를 선택하세요.';
        if(this.clinicMapRows.length) {this.clinicMapRows=immutable([]);this.clinicRedraw();}
        else this.syncClinic3d?.();
        return;
      }
      timer=setTimeout(async()=>{
        const {rows,failed}=await readShards(core.shards,b);
        if(req!==viewRequest || !this.clinicActive)return;
        const directory=currentClinicFacilities(rows,core.sources.facilities?.asOf);
        this.clinicMapRows=immutable(directory.filter(row=>contains(b,row.coordinate) && this.clinicMatches(row,false)));
        this.clinicViewNotice=failed ? '일부 지도 자료를 불러오지 못했습니다.' : this.clinicMapRows.length ? '' : '이 화면에 표시할 좌표가 없습니다.';
        this.clinicRedraw();
      },130);
    },
    inspectClinicPoints(rows,pinned=false){this.clinicViewFacilities(rows,pinned);},
    clinicViewFacilities(rows,pinned=false){
      if(!this.clinicActive || ((this.clinicPinned || this.clinicStationCard) && !pinned))return;
      if(pinned)this.clinicCloseStation();
      this.clinicCard=rows?.length ? immutable([...rows]) : null;
      this.clinicPinned=Boolean(rows?.length && pinned);
      if(this.clinicPinned){this.closeDongBuilding?.(); this.selectedGtx=null;this.selectedApartmentGroup=null;}
      if(pinned) {
        const only=rows?.length===1 && rows[0];
        if(only && Object.hasOwn(CLINIC_KINDS,only.kind) && validCoordinate(only.coordinate)) this.clinicShowCatchment(only);
        else this.clinicClearCatchment();
      }
    },
    clinicClearCatchment(){
      catchment?.select(null);
      if(!this.clinicCatchment)return;
      this.clinicCatchment=null;this.clinicCatchmentPlace=null;this.clinicCatchmentPin='';this.clinicRedraw();
    },
    clinicShowCatchment(place){
      if(!this.clinicPinned || !Object.hasOwn(CLINIC_KINDS,place?.kind) || !validCoordinate(place.coordinate))return;
      if(!catchment)catchment=new FacilityCatchment(()=>{
        this.clinicCatchment=immutable({...catchment.state});
        this.clinicRedraw();
      });
      this.clinicCatchmentPlace=place;this.clinicCatchmentPin='';
      catchment.select(place,this.clinicRadius,Boolean(catchment.state?.failed));
      this.clinicCatchment=immutable({...catchment.state});
      this.clinicRedraw();
    },
    clinicInspectApartments(group){if(group?.length)this.clinicCatchmentPin=catchmentGroupLabel(group);},
    clinicCatchmentRowLabel(row){return catchmentGroupLabel([row]);},
    get clinicCatchmentSummary(){return facilityCatchmentSummary(this.clinicCatchment);},
    clinicDismiss(){this.clinicCard=null;this.clinicPinned=false;this.clinicStationCard=null;this.clinicClearCatchment();},
    clinicDistance(row) {
      const c=this.clinicCurrent;
      if(!c || !row?.coordinate)return '';
      const m=distance(c.coordinate,row.coordinate);
      return '후보 '+c.id+'에서 직선 '+m;
    },
    clinicBeginPick(move=false) {
      if(!move && this.clinicCandidates.length>=3){this.clinicPanel='비교';this.clinicNotice='세 후보가 있습니다. 후보를 선택해 위치를 옮기거나 삭제하세요.';return;}
      this.clinicNotice='';this.walkPicking=null;this.clinicDismiss();
      this.clinicPicking=move ? this.clinicSelectedId : 'new';
      this.clinicPanel='지도';this.clinicRedraw();this.$nextTick(()=>this.$refs.mapPage?.querySelector('.clinic-strip')?.scrollIntoView({block:'start'}));
    },
    clinicCancelPick(){
      this.clinicPicking='';
      if(this.clinicPanel==='지도')this.clinicPanel=this.clinicCurrent?'비교':'동네';
      this.clinicRedraw();
    },
    placeClinicCandidate(p,name){this.clinicPickPoint(p,name);},
    clinicPickPoint(p,name='') {
      if(!this.clinicActive || !validCoordinate(p))return;
      const gu=districtAt(p,this.data.geo);
      if(!gu){this.clinicNotice='서울·성남 경계 안에 후보 핀을 놓아 주세요.';return;}
      const moving=SLOTS.includes(this.clinicPicking);
      const slot=moving ? this.clinicPicking : SLOTS.find(id=>!this.clinicCandidates.some(c=>c.id===id));
      if(!slot){this.clinicNotice='후보가 세 곳입니다. 비교에서 기존 후보를 선택해 위치를 옮길 수 있어요.';return;}
      const existing=this.clinicCandidates.find(c=>c.id===slot);
      const row=existing ? {...existing,coordinate:[...p],district:gu} : makeCandidate(slot,p,typeof name==='string'?name.slice(0,70):'',gu);
      if(!existing)row.department=this.clinicKind;
      this.clinicCandidates=[...this.clinicCandidates.filter(c=>c.id!==slot),row].sort((a,b)=>a.id.localeCompare(b.id));
      this.clinicSelectedId=slot;this.clinicPicking='';this.clinicPanel='비교';this.clinicNotice='';
      this.clinicDismiss();this.closeDongBuilding?.();this.clinicSave();this.clinicCompare();this.clinicRedraw();
    },
    clinicPickCenter(){const v=this.mapView;if(v)this.clinicPickPoint(mapProjection.toLL(v.x+v.w/2,v.y+v.w*viewRatio(v)/2));},
    selectClinicCandidate(id){this.clinicSelectCandidate(id);},
    clinicSelectCandidate(id,panel='비교'){
      if(!this.clinicCandidates.some(c=>c.id===id))return;
      this.clinicSelectedId=id;this.clinicPicking='';this.clinicDismiss();this.clinicDelete='';
      this.clinicPanel=panel;this.clinicListLimit=20;this.clinicAccessLimit=20;
      if(panel==='비교' && !this.clinicCurrentResult && !this.clinicCompareBusy)this.clinicCompare();
      this.clinicRedraw();
    },
    async clinicFocusCandidate(c) {
      const area=c.district?.slice(0,2);if(!area || !c.coordinate)return;
      if(this.area!==area){this.area=area;await this.$nextTick();}
      this.focusGu(c.district);
      const [x,y]=mapProjection.toXY(...c.coordinate), v=this.mapView,px=viewPixelWidth(v),ratio=viewRatio(v);
      const b=radiusBoundsForView(c.coordinate,this.clinicRadius*1.3);
      const w=Math.max(b[0],b[1]/ratio);
      this.mapView={x:x-w/2,y:y-w*ratio/2,w,ratio,pixelWidth:px};this.mapRenderedArea=area;this.clinicRedraw();
    },
    clinicRemove(id){
      if(this.clinicDelete!==id){this.clinicDelete=id;return;}
      this.clinicCandidates=this.clinicCandidates.filter(c=>c.id!==id);this.clinicSelectedId=this.clinicCandidates[0]?.id || '';
      this.clinicDelete='';this.clinicPicking='';this.clinicSave();this.clinicCompare();this.clinicRedraw();
    },
    clinicSetRadius(value){if(!RADII.includes(value))return;this.clinicRadius=value;this.clinicSave();this.clinicCompare();if(this.clinicCatchmentPlace)this.clinicShowCatchment(this.clinicCatchmentPlace);else this.clinicRedraw();},
    async clinicCompare() {
      const request=++comparisonRequest;
      this.clinicComparisons={};this.clinicCompareBusy=false;
      if(!this.clinicActive || this.clinicState!=='ready' || !this.clinicCandidates.length || this.clinicPanel!=='비교')return;
      this.clinicCompareBusy=true;
      try {
        const candidates=[...this.clinicCandidates], radius=this.clinicRadius, initial=context;
        const more=initial ? null : this.clinicLoadContext();
        const rows=await Promise.all(candidates.map(async c=>[c.id,await compareAt(c,radius,core,initial)]));
        if(request!==comparisonRequest)return;
        this.clinicComparisons=immutable(Object.fromEntries(rows));this.clinicCompareBusy=false;
        if(more){
          const aux=await more;
          if(!aux || request!==comparisonRequest)return;
          this.clinicComparisons=immutable(Object.fromEntries(rows.map(([id,value],i)=>[id,{...value,access:nearbyRows(aux.points,candidates[i].coordinate,radius)}])));
        }
      } catch {if(request===comparisonRequest)this.clinicNotice='주변 자료 조회에 실패했습니다. 다시 조회해 주세요.';}
      finally{if(request===comparisonRequest)this.clinicCompareBusy=false;}
    },
    clinicCount(c,kind){const v=this.clinicComparisons[c.id];return v?countLabel(v.counts[kind],this.clinicSources.facilities,v.medicalFailure):'—';},
    clinicShopCount(c){const v=this.clinicComparisons[c.id];return v?countLabel(v.shopCount,this.clinicSources.shops,v.shopFailure):'—';},
    clinicMatches(row,list) {
      if(!isFieldFacility(row))return false;
      if(row.kind==='pharmacy')return this.clinicShowPharmacies;
      if(!Object.hasOwn(CLINIC_KINDS,row.kind))return false;
      if((list || this.clinicOnlyKind) && row.kind!==this.clinicKind)return false;
      return !this.clinicFilter || row.departments?.includes(this.clinicFilter);
    },
    clinicChangeFilter(){this.clinicDismiss();this.clinicListLimit=20;this.scheduleClinicView();},
    clinicAccess(c,kind) {
      const result=this.clinicComparisons[c.id];if(!result)return '—';
      if(this.clinicContextState==='loading')return '조회 중';
      if(this.clinicContextState==='error')return '조회 실패';
      const row=result.access.find(p=>p.kind===kind);
      if(row)return row.name+' · '+this.clinicMeters(row.meters);
      const state=this.clinicSources[kind]?.status;
      return ['available','ready'].includes(state) ? '반경 안 등록 0곳' : state==='partial' ? '수록 범위 내 0곳 · 일부 자료' : '자료 없음';
    },
    get clinicNearbyList(){return (this.clinicCurrentResult?.facilities||[]).filter(r=>this.clinicMatches(r,true));},
    get clinicRoadAccess(){return (this.clinicCurrentResult?.access || []).filter(p=>p.kind!=='metro');},
    clinicMeters(m){return m>=1000?(m/1000).toFixed(2)+'km':Math.round(m)+'m';},
    clinicCost(c,key){return c.costs[key]==null?'미확인':Number(c.costs[key]).toLocaleString()+'만원';},
    clinicVisibleChecks:visibleChecks,clinicOutstanding:outstanding,
    get clinicFieldGroups(){
      const c=this.clinicCurrent;
      if(!c)return [];
      return visibleChecks(c).map(([group,title,items])=>[group,title,items.filter(([key])=>this.clinicFieldFilter==='전체' || (c.checks[key]?.status||'미확인')===this.clinicFieldFilter)]).filter(([, ,items])=>items.length);
    },
    clinicMarkVisit(){
      if(!this.clinicCurrent || this.clinicCurrent.visited)return;
      const now=new Date();
      this.clinicUpdate('visited',new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,16));
    },
    clinicUpdate(key,value){if(!this.clinicCurrent)return;this.clinicCurrent[key]=value;this.clinicSave();if(key==='name')this.clinicRedraw();},
    clinicSetCost(key,value){const c=this.clinicCurrent;if(!c)return;const amount=costValue(value);if(amount===null)delete c.costs[key];else c.costs[key]=amount;this.clinicSave();},
    clinicSetCheck(key,field,value){const c=this.clinicCurrent;if(!c)return;c.checks[key]={status:'미확인',memo:'',...c.checks[key],[field]:value};this.clinicSave();},
    clinicExport(){const blob=new Blob([JSON.stringify(this.clinicBook(),null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);
      const a=document.createElement('a');a.href=url;a.download='개업임장-후보지.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
    async clinicReadImport(input){const f=input.files?.[0];input.value='';if(!f)return;this.clinicImport=null;
      try{if(f.size>180000)throw new Error('기록 파일이 너무 큽니다.');const book=checkedNotebook(JSON.parse(await f.text()));
        for(const c of book.candidates){c.district=districtAt(c.coordinate,this.data.geo);if(!c.district)throw new Error('서울·성남 범위 밖의 후보가 포함되어 있습니다.');}
        this.clinicImport=book;this.clinicNotice='';
      }catch(e){this.clinicNotice=e instanceof SyntaxError?'JSON 기록 파일을 읽을 수 없습니다.':e.message;}},
    clinicConfirmImport(){if(!this.clinicImport)return;this.clinicPanel='비교';this.clinicApplyBook(this.clinicImport);this.clinicImport=null;this.clinicSave();},
    clinicWalkTo(row){if(!this.clinicCurrent || !isWalkingCoverage(this.clinicCurrent.coordinate) || !isWalkingCoverage(row.coordinate))return;
      this.clinicCancelPick();this.clearWalk();this.walkActive=true;this.walkStart=[...this.clinicCurrent.coordinate];this.walkEnd=[...row.coordinate];this.calculateWalk();
      this.$nextTick(()=>this.$refs.mapPage?.querySelector('.walk-panel')?.scrollIntoView({block:'center'}));},
    clinicWalkAvailable(row){return this.clinicCurrent && isWalkingCoverage(this.clinicCurrent.coordinate) && isWalkingCoverage(row.coordinate);},
  };
}
function distance(a,b){const m=distanceMeters(a,b);return m>=1000?(m/1000).toFixed(2)+'km':Math.round(m)+'m';}
function radiusBoundsForView(p,m){const b=radiusBounds(p,m),sw=mapProjection.toXY(b[0],b[1]),ne=mapProjection.toXY(b[2],b[3]);return [ne[0]-sw[0],sw[1]-ne[1]];}


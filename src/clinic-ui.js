import { CLINIC_KINDS, COSTS, STATUS, SLOTS, RADII, NOTEBOOK_KEY, checkedNotebook, makeCandidate, outstanding, visibleChecks, validCoordinate, costValue } from './clinic-notebook.js';
import { clinicJson, regionKey, districtAt, isPilotDistrict, viewportBounds, radiusBounds, contains, readShards, compareAt, countLabel } from './clinic-data.js';
import { mapProjection, viewRatio, viewPixelWidth } from './map.js';
import { distanceMeters, isWalkingCoverage } from './walking.js';

export function createClinicController() {
  let core=null, context=null, regions={}, addressOnly=[], dataRequest=0, viewRequest=0, comparisonRequest=0, timer, storageListener;
  const immutable = values=>Object.freeze(values);
  return {
    clinicActive:false, clinicPanel:'동네', clinicKind:'koreanClinic', clinicFilter:'', clinicRadius:500, clinicPicking:'',
    clinicCandidates:[], clinicSelectedId:'', clinicComparisons:{}, clinicCompareBusy:false,
    clinicMapRows:immutable([]), clinicCard:null, clinicPinned:false, clinicNotice:'', clinicViewNotice:'',
    clinicState:'idle', clinicFailed:[], clinicSources:{}, clinicRevision:0, clinicImport:null, clinicDelete:'',
    clinicListLimit:20, clinicAccessLimit:20, clinicOnlyKind:false,
    clinicKinds:CLINIC_KINDS, clinicStatuses:STATUS, clinicCosts:COSTS, clinicRadii:RADII,
    clinicSetup() {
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
    clinicDestroy(){ clearTimeout(timer); ++dataRequest; ++viewRequest; ++comparisonRequest; window.removeEventListener('storage',storageListener); },
    clinicApplyBook(book) {
      this.clinicCandidates=book.candidates; this.clinicRadius=book.radius;
      if(!book.candidates.some(c=>c.id===this.clinicSelectedId)) this.clinicSelectedId=book.candidates[0]?.id || '';
      this.clinicPicking=''; this.clinicDelete='';
      if(this.clinicActive) {this.clinicCompare(); this.clinicRedraw();}
    },
    clinicSave() {
      try {localStorage.setItem(NOTEBOOK_KEY, JSON.stringify(this.clinicBook()));}
      catch {this.clinicNotice='이 기기에 저장할 수 없습니다. 기록 내보내기로 보관하세요.';}
    },
    clinicBook(){ return {version:1,candidates:this.clinicCandidates,radius:this.clinicRadius}; },
    async toggleClinic() {
      this.clinicActive=!this.clinicActive; this.clinicPicking=''; this.clinicDismiss();
      if(!this.clinicActive) {++viewRequest; clearTimeout(timer); this.clinicMapRows=immutable([]); this.clinicRedraw(); return;}
      if(this.mapDataMode!=='real'){ this.mapDataMode='real'; this.changeMapDataMode(); }
      this.clinicPanel='동네'; this.walkPicking=null;
      if(this.clinicState!=='ready' || this.clinicFailed.length) await this.clinicLoad();
      else {this.scheduleClinicView(); this.clinicCompare();}
    },
    async clinicLoad() {
      const request=++dataRequest; this.clinicState='loading'; this.clinicFailed=[];
      const [manifest,aux]=await Promise.allSettled([clinicJson('core/index.json'),clinicJson('context.json').catch(()=>clinicJson('context-public.json'))]);
      if(request!==dataRequest)return;
      core=manifest.value || null; context=aux.value || null;
      const [stats,unlocated]=await Promise.allSettled([
        core?.regionsFile ? clinicJson('core/'+core.regionsFile) : {},
        core?.unlocatedFile ? clinicJson('core/'+core.unlocatedFile) : []
      ]);
      if(request!==dataRequest)return;
      regions=stats.value || {}; addressOnly=unlocated.value || [];
      this.clinicSources=immutable({...core?.sources,...context?.sources});
      this.clinicFailed=[[manifest,'기관·인구·상권'],[aux,'교통·유동'],[stats,'동 통계'],[unlocated,'주소 목록']].filter(([j])=>j.status==='rejected').map(([,label])=>label);
      this.clinicState='ready'; this.clinicRevision++;
      this.scheduleClinicView(); this.clinicCompare();
    },
    get clinicPilot(){return this.area==='11' || (this.area==='41' && (this.selectedCity==='4113' || isPilotDistrict(this.selectedGu)));},
    get clinicDong() {return this.clinicPilot && this.selectedDong ? this.mapSelectedRegion : null;},
    get clinicStats(){void this.clinicRevision; return regions[regionKey(this.clinicDong)] || null;},
    get clinicFlow(){void this.clinicRevision; return this.clinicDong?.kind==='dong' ? context?.flowByAdmin?.[this.clinicDong.code] : null;},
    get clinicAddressRows(){void this.clinicRevision;const r=this.clinicDong; if(!r)return []; const k=r.kind==='legal'?'legalCode':'adminCode';return addressOnly.filter(x=>x[k]===(r.sourceCode || r.code) && x.kind===this.clinicKind);},
    get clinicGroupCounts(){return Object.entries(CLINIC_KINDS).map(([kind,label])=>({kind,label,value:this.clinicStats?.facilities ? countLabel(this.clinicStats.facilities[kind],this.clinicSources.facilities):'자료 없음'}));},
    get clinicShopGroups(){return Object.entries(this.clinicDong?.businesses?.categories || {}).sort((a,b)=>b[1]-a[1]);},
    get clinicCurrent(){return this.clinicCandidates.find(c=>c.id===this.clinicSelectedId) || null;},
    get clinicCurrentResult(){return this.clinicComparisons[this.clinicSelectedId] || null;},
    get clinicComparisonRows() {
      const rows=[
        ['문제 있음',c=>outstanding(c).problems.join(' · ')||'없음'],
        ['현장 미확인',c=>outstanding(c).missing.length+'개'],
        ...Object.entries(CLINIC_KINDS).map(([k,name])=>[name,c=>this.clinicCount(c,k)]),
        ['주변 점포',c=>this.clinicShopCount(c)],
        ...[['bus','버스정류장'],['metro','철도역'],['parking','주차장']].map(([k,name])=>[name,c=>this.clinicAccess(c,k)]),
        ...COSTS.map(([k,name])=>[name,c=>this.clinicCost(c,k)])
      ];
      return rows.map(([label,read])=>({label,cells:this.clinicCandidates.map(read)}));
    },
    get clinicPermitText(){
      const type=this.clinicCurrent?.department;
      if(['hospital','koreanHospital'].includes(type))return '병원급 개설 허가 · 건물 용도와 시설 기준을 관할 시도에 확인하세요.';
      if(['koreanClinic','clinic','dentalClinic'].includes(type))return '의원급 개설 신고 · 건축물대장과 평면도를 준비해 관할 보건소에 확인하세요.';
      return '예정 업종의 등록 절차와 건물 용도를 관할 기관에서 확인하세요.';
    },
    clinicOpenPanel(name){this.clinicPanel=name;this.clinicDelete='';this.$nextTick(()=>this.$refs.mapPage?.querySelector('.clinic-panel')?.scrollIntoView({block:'start'}));},
    clinicChooseTabCandidate(id){const tab=this.clinicPanel;this.clinicSelectCandidate(id);this.clinicPanel=tab;},
    async clinicJump(area){
      if(this.area!==area){this.area=area;await this.$nextTick();}
      if(area==='41'){const city=this.gyeonggiCities.find(c=>c.code==='4113');if(city && this.selectedCity!==city.code)this.selectCity(city);}
      const list=this.$refs.mapChoiceList;list?.focus();list?.scrollIntoView({block:'center'});
    },
    get clinicMapState(){return {active:this.clinicActive && this.tab==='map' && this.mapDataMode==='real',picking:Boolean(this.clinicPicking),points:this.clinicMapRows,
      candidates:this.clinicCandidates.map(c=>({id:c.id,name:c.name,coordinate:c.coordinate})),activeCandidateId:this.clinicSelectedId,radius:this.clinicRadius};},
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
        this.clinicMapRows=immutable(rows.filter(row=>contains(b,row.coordinate) && this.clinicMatches(row,false)));
        this.clinicViewNotice=failed ? '일부 지도 자료를 불러오지 못했습니다.' : this.clinicMapRows.length ? '' : '이 화면에 표시할 좌표가 없습니다.';
        this.clinicRedraw();
      },130);
    },
    inspectClinicPoints(rows,pinned=false){this.clinicViewFacilities(rows,pinned);},
    clinicViewFacilities(rows,pinned=false){
      if(!this.clinicActive || (this.clinicPinned && !pinned))return;
      this.clinicCard=rows?.length ? immutable([...rows]) : null;
      this.clinicPinned=Boolean(rows?.length && pinned);
      if(this.clinicPinned){this.closeDongBuilding?.(); this.selectedGtx=null;this.selectedApartmentGroup=null;}
    },
    clinicDismiss(){this.clinicCard=null;this.clinicPinned=false;},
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
    clinicSelectCandidate(id){if(!this.clinicCandidates.some(c=>c.id===id))return;this.clinicSelectedId=id;this.clinicPicking='';this.clinicDismiss();this.clinicDelete='';this.clinicPanel='비교';this.clinicListLimit=20;this.clinicAccessLimit=20;this.clinicRedraw();},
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
    clinicSetRadius(value){if(!RADII.includes(value))return;this.clinicRadius=value;this.clinicSave();this.clinicCompare();this.clinicRedraw();},
    async clinicCompare() {
      const request=++comparisonRequest;
      this.clinicComparisons={};this.clinicCompareBusy=false;
      if(!this.clinicActive || this.clinicState!=='ready' || !this.clinicCandidates.length)return;
      this.clinicCompareBusy=true;
      try {
        const rows=await Promise.all(this.clinicCandidates.map(async c=>[c.id,await compareAt(c,this.clinicRadius,core,context)]));
        if(request===comparisonRequest)this.clinicComparisons=immutable(Object.fromEntries(rows));
      } catch {if(request===comparisonRequest)this.clinicNotice='주변 자료 조회에 실패했습니다. 다시 조회해 주세요.';}
      finally{if(request===comparisonRequest)this.clinicCompareBusy=false;}
    },
    clinicCount(c,kind){const v=this.clinicComparisons[c.id];return v?countLabel(v.counts[kind],this.clinicSources.facilities,v.medicalFailure):'—';},
    clinicShopCount(c){const v=this.clinicComparisons[c.id];return v?countLabel(v.shopCount,this.clinicSources.shops,v.shopFailure):'—';},
    clinicMatches(row,list) {
      if(this.clinicFilter)return row.departments?.includes(this.clinicFilter) || (list && row.kind==='pharmacy');
      return (list || this.clinicOnlyKind) ? row.kind===this.clinicKind || (list && row.kind==='pharmacy') : true;
    },
    clinicChangeFilter(){this.clinicDismiss();this.clinicListLimit=20;this.scheduleClinicView();},
    clinicAccess(c,kind) {
      const result=this.clinicComparisons[c.id];if(!result)return '—';
      const row=result.access.find(p=>p.kind===kind);
      if(row)return row.name+' · '+this.clinicMeters(row.meters);
      const state=this.clinicSources[kind]?.status;
      return state==='ready' ? '반경 안 등록 0곳' : state==='partial' ? '수록 범위 내 0곳 · 일부 자료' : '자료 없음';
    },
    get clinicNearbyList(){return (this.clinicCurrentResult?.facilities||[]).filter(r=>this.clinicMatches(r,true));},
    clinicMeters(m){return m>=1000?(m/1000).toFixed(2)+'km':Math.round(m)+'m';},
    clinicCost(c,key){return c.costs[key]==null?'미확인':Number(c.costs[key]).toLocaleString()+'만원';},
    clinicVisibleChecks:visibleChecks,clinicOutstanding:outstanding,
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
    clinicConfirmImport(){if(!this.clinicImport)return;this.clinicApplyBook(this.clinicImport);this.clinicImport=null;this.clinicSave();this.clinicPanel='비교';},
    clinicWalkTo(row){if(!this.clinicCurrent || !isWalkingCoverage(this.clinicCurrent.coordinate) || !isWalkingCoverage(row.coordinate))return;
      this.clinicCancelPick();this.clearWalk();this.walkActive=true;this.walkStart=[...this.clinicCurrent.coordinate];this.walkEnd=[...row.coordinate];this.calculateWalk();
      this.$nextTick(()=>this.$refs.mapPage?.querySelector('.walk-panel')?.scrollIntoView({block:'center'}));},
    clinicWalkAvailable(row){return this.clinicCurrent && isWalkingCoverage(this.clinicCurrent.coordinate) && isWalkingCoverage(row.coordinate);},
  };
}
function distance(a,b){const m=distanceMeters(a,b);return m>=1000?(m/1000).toFixed(2)+'km':Math.round(m)+'m';}
function radiusBoundsForView(p,m){const b=radiusBounds(p,m),sw=mapProjection.toXY(b[0],b[1]),ne=mapProjection.toXY(b[2],b[3]);return [ne[0]-sw[0],sw[1]-ne[1]];}


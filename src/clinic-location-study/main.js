import Alpine from 'alpinejs';
import {study, clinicsFor} from './evidence.js';
import {publicFinance, compareLedger, estimateMonthlyRent} from './finance.js';
import {median} from './pattern-model.js';
import {tracks, makeStudyScope} from './line-scope.js';
import './study-map.js';
import './patterns.js';
import '../opening-guide/style.css';
import './style.css';

const format = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:1});
const ledgerPrefix = 'buja.location-study.finance.v1/';
const radii = [500, 1000, 1500];
const anchors = new Map(study.anchors.map(anchor => [anchor.id, anchor]));
const clinics = new Map(study.clinics.map(clinic => [clinic.id, clinic]));
const scope = makeStudyScope(study.anchors,study.clinics);
const mapClinics = Object.freeze([...study.clinics,...(study.nearbyClinics || [])]);
const pageSize = 60;
const nameOrder = (a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id);
const isNumber = Number.isFinite;
const display = (value, unit = '') => isNumber(value) ? format.format(value) + unit : '자료 없음';
const distance = value => isNumber(value) ? Math.round(value).toLocaleString('ko-KR') + 'm' : '자료 없음';
const period = value => typeof value === 'string' && value.length >= 7 ? value.slice(2, 4) + '. ' + value.slice(5, 7) : '미확인';
const money = won => isNumber(won) ? display(Math.round(won / 10000), '만원') : '자료 없음';
const emptyLedger = () => ({rentMonth:'', salesMonth:'', rentManwon:'', salesManwon:'', feesManwon:'', basis:'scenario'});
const normalize = value => value.replace(/\s/g,'').toLocaleLowerCase('ko');

function readLedger() {
  const records={};
  try {
    for (let i=0;i<localStorage.length;i++) {
      const key=localStorage.key(i);
      if (!key?.startsWith(ledgerPrefix)) continue;
      const id=key.slice(ledgerPrefix.length);
      if (!clinics.has(id)) continue;
      try {
        const record=JSON.parse(localStorage.getItem(key));
        if (record && compareLedger(record).valid) records[id]=record;
      } catch { /* A malformed record must not hide other saved comparisons. */ }
    }
  } catch { /* Restricted browsers can still use the calculator without saving. */ }
  return records;
}

const comparisonFields = [
  ['anchor', '가장 가까운 조사 기점'], ['opened', '개설 연월'], ['staff', '신고 한의사'],
  ['households', '500m 확인 아파트 세대'], ['competition', '500m 다른 한의원'], ['daily', '250m 생활업소'],
  ['rentArea', '공식 임대료 조사 권역'], ['rentUnit', '집합상가 2층 표본 환산임대료'],
  ['ledgerMonth', '월세·매출 입력 기준'], ['rent', '입력 월세'], ['sales', '입력 월 총매출'], ['share', '매출 대비 월세'],
].map(([id,label]) => ({id,label}));

Alpine.data('locationStudy', () => ({
  allClinics:study.clinics, anchors:study.anchors, sources:study.sources, coverage:study.coverage,
  radii, comparisonFields, tracks, mapClinics, trackId:'shin', anchorId:'all', radius:1000, search:'', order:'distance', activeId:'', listLimit:pageSize,
  compareIds:[], comparePick:'', records:{}, form:emptyLedger(), drafts:{}, status:'', editingLedger:false, rentArea:'',
  init() {
    this.records = readLedger();
    const params = new URLSearchParams(location.search);
    this.anchorId = anchors.has(params.get('anchor')) ? params.get('anchor') : 'all';
    this.radius = radii.includes(Number(params.get('radius'))) ? Number(params.get('radius')) : 1000;
    const deep = clinics.get(params.get('clinic'));
    const requested = params.get('line');
    if (requested === 'all' || tracks.some(t => t.id === requested)) this.trackId = requested;
    else this.trackId = scope.preferredTrack(this.anchorId) ||
      (deep && !scope.match(deep,'shin') ? scope.preferredTrack(deep.anchors[0].id) : 'shin');
    if (this.anchorId !== 'all' && !scope.onTrack(this.trackId,this.anchorId)) this.trackId = scope.preferredTrack(this.anchorId);
    if (deep) {
      if (!scope.match(deep,this.trackId,this.anchorId)) this.anchorId='all';
      if (!scope.match(deep,this.trackId)) this.trackId=scope.preferredTrack(deep.anchors[0].id);
      const needed=scope.match(deep,this.trackId,this.anchorId).meters;
      this.radius=radii.find(r=>r>=Math.max(needed,this.radius)) || 1500;
    }
    this.activeId = deep?.id || this.results[0]?.id || '';
    if (deep) this.revealActive();
    this.compareIds = [this.activeId, ...this.results.filter(c => c.id !== this.activeId).map(c => c.id)].filter(Boolean).slice(0,2);
    this.loadForm();
    if (location.hash) this.$nextTick(() => {
      const target=document.getElementById(location.hash.slice(1));
      if (target instanceof HTMLDetailsElement) target.open=true;
      target?.scrollIntoView({block:'start',behavior:'instant'});
    });
  },
  get anchor() { return anchors.get(this.anchorId); },
  get active() { return clinics.get(this.activeId); },
  get match() { return scope.match(this.active,this.trackId,this.anchorId) ?? this.active?.anchors[0]; },
  get activeAnchor() { return anchors.get(this.match?.id); },
  get trackLabel() { return tracks.find(t=>t.id===this.trackId)?.label || '전체 생활권'; },
  get trackAnchors() { return this.stopsFor(this.trackId); },
  get shownTracks() { return tracks.filter(t=>this.trackId==='all' || t.id===this.trackId); },
  stopsFor(track) {
    const stops=study.anchors.filter(a=>scope.onTrack(track,a.id));
    return track==='suin' ? stops.sort((a,b)=>b.coordinate[1]-a.coordinate[1]) : stops;
  },
  get localCohort() {
    return this.match ? clinicsFor(this.match.id, this.radius) : [];
  },
  get results() {
    const term = normalize(this.search.trim());
    const rows = scope.rows(this.trackId,this.anchorId,this.radius).filter(c => !term || normalize(c.name+' '+c.address).includes(term));
    return rows.sort((a,b) => {
      if (this.order === 'name') return nameOrder(a,b);
      if (this.order === 'opened') return (b.openedOn || '').localeCompare(a.openedOn || '') || nameOrder(a,b);
      if (this.order === 'housing') return (b.housing.households ?? -1) - (a.housing.households ?? -1) || nameOrder(a,b);
      return scope.match(a,this.trackId,this.anchorId).meters - scope.match(b,this.trackId,this.anchorId).meters || nameOrder(a,b);
    });
  },
  get peers() { return this.compareIds.map(id => clinics.get(id)).filter(Boolean); },
  get listRows() { return this.results.slice(0,this.listLimit); },
  more() { this.listLimit+=pageSize; },
  revealActive() { this.listLimit=Math.max(this.listLimit,this.results.findIndex(c=>c.id===this.activeId)+1); },
  get isPinned() { return this.compareIds.includes(this.activeId); },
  get finance() { return this.active ? publicFinance(this.active) : null; },
  get saved() { return this.records[this.activeId]; },
  get liveRatio() { return compareLedger(this.form); },
  get savedRatio() { return this.saved ? compareLedger(this.saved) : null; },
  get guideUrl() {
    if (!this.match) return '../opening-guide/';
    const query = new URLSearchParams({site:this.match.id, radius:String(this.radius),scope:'korean',facility:this.activeId,studyLine:this.trackId});
    return '../opening-guide/?'+query+'#field-map';
  },
  get mapUrl() {
    if (!this.active) return '';
    const [lon,lat] = this.active.coordinate;
    return 'https://map.kakao.com/link/map/'+encodeURIComponent(this.active.name)+','+lat+','+lon;
  },
  get observations() {
    const clinic = this.active, match = this.match;
    if (!clinic || !match) return [];
    const nearest = anchors.get(match.id), bus = nearest.type === 'bus' || nearest.id === 'daejang';
    const comparisons = this.localCohort;
    const households = clinic.housing.households, shops = clinic.shops.daily, rivals = clinic.competition.korean;
    const homesMedian = median(comparisons.map(c => c.housing.households));
    const shopMedian = median(comparisons.map(c => c.shops.daily));
    const peerMedian = median(comparisons.map(c => c.competition.korean));
    const homeText = !isNumber(households) || !isNumber(homesMedian) ? '단지 정문에서 병원까지 오는 주거 동선을 현장에서 확인해야 합니다.'
      : households >= homesMedian ? '확인된 배후 세대가 같은 기점권 기관 중앙값 이상입니다. 주거지에서 반복 방문하기 편한 위치인지 살펴볼 만합니다.'
      : '확인된 아파트 세대만으로는 주거 수요를 해석하기 어렵습니다. 단독·다세대 주택과 직장인의 접근도 확인하세요.';
    const shopText = !isNumber(shops) || !isNumber(shopMedian) ? '생활업소의 영업시간과 건물 입구가 겹치는지 확인하세요.'
      : shops >= shopMedian ? '생활업소가 모인 길에서 간판을 접할 가능성이 있습니다. 장보기 동선과 한의원 출입구가 같은 쪽인지 걸어보세요.'
      : '생활업소 밀도가 낮아도 주거지·버스·차량으로 바로 오는 환자가 있을 수 있습니다. 가장 가까운 하차점에서 출입구를 찾아보세요.';
    const rivalText = !isNumber(rivals) || !isNumber(peerMedian) ? '인접한 한의원의 진료시간과 통증 진료 구성을 비교해 보세요.'
      : rivals >= peerMedian && rivals > 0 ? '같은 진료권에 다른 한의원이 모여 있습니다. 저녁·토요일 진료, 주차와 통증 진료 구성에서 차이가 있는지 확인하세요.'
      : '인접 공급이 적은 곳에서는 생활권 밖 의료기관으로 이동하는 동선도 중요합니다. 큰길·환승·주차가 실제 선택을 어떻게 바꾸는지 보세요.';
    return [
      {label:'접근 경로', fact:nearest.name+' '+distance(match.meters)+' 직선'+(match.walk?' · 보행 약 '+display(match.walk.minutes,'분'):''),
        view:bus?'대장동은 버스·주거 생활권입니다. 정류장에서 단지를 오가는 주민이 이 건물 앞을 통과하는지 확인하세요.'
          :match.meters<=500?'역에서 도보 접근을 기대할 수 있는 거리입니다. 주 출구에서 건물까지 횡단 대기, 간판 노출과 출입구 단차를 확인하세요.'
          :'역세권의 바깥쪽에서는 역 거리만으로 접근성을 읽기 어렵습니다. 환자가 이용할 버스 하차점·주차장부터 건물 입구까지 걸어보세요.'},
      {label:'주거 배후', fact:'500m 확인 '+display(households,'세대')+' · 기점권 중앙값 '+display(homesMedian,'세대'), view:homeText},
      {label:'생활상권', fact:'250m 생활업소 '+display(shops,'곳')+' · 기점권 중앙값 '+display(shopMedian,'곳'), view:shopText},
      {label:'인접 한의원', fact:'500m 다른 한의원 '+display(rivals,'곳')+' · 기점권 중앙값 '+display(peerMedian,'곳'), view:rivalText},
    ];
  },
  display, distance, money, period, estimateMonthlyRent, radiusLabel:m => m<1000?m+'m':(m/1000)+'km',
  anchorName(id) { return anchors.get(id)?.name || ''; },
  listingMeta(clinic) {
    const link=scope.match(clinic,this.trackId,this.anchorId);
    return link ? this.anchorName(link.id)+' · '+period(clinic.openedOn)+' '+(clinic.dateKind==='인허가일'?'인허가':'개설') : '';
  },
  countAt(id) { return scope.rows('all',id,this.radius).length; },
  onFilter() {
    this.listLimit=pageSize;
    if (!this.results.some(c => c.id === this.activeId)) this.select(this.results[0]?.id || '');
    else this.sync();
  },
  chooseTrack(id) {
    this.trackId=id;this.chooseAnchor('all');
  },
  chooseAnchor(id, scroll=false, track=this.trackId) {
    this.trackId=track;
    this.anchorId=id;this.search='';this.onFilter();
    if(scroll)this.$nextTick(()=>document.getElementById('clinics').scrollIntoView({block:'start'}));
  },
  select(id, scroll=false) {
    if (id !== this.activeId) {
      if (this.activeId && this.editingLedger) this.drafts[this.activeId] = {...this.form};
      this.activeId=id;this.loadForm();
    }
    this.sync();
    if (scroll) this.$nextTick(()=>{
      const title=document.getElementById('clinic-name');
      title?.focus({preventScroll:true});
      if (matchMedia('(max-width: 740px)').matches) title?.scrollIntoView({block:'start'});
    });
  },
  openExternal(id) {
    const clinic=clinics.get(id);
    if (!clinic) return;
    if (!scope.match(clinic,this.trackId)) this.trackId=scope.preferredTrack(clinic.anchors[0].id);
    if (!scope.match(clinic,this.trackId,this.anchorId)) this.anchorId='all';
    this.search='';this.radius=Math.max(this.radius,radii.find(r=>r>=scope.match(clinic,this.trackId,this.anchorId).meters));
    this.select(id);
    this.revealActive();
    this.$nextTick(()=>document.getElementById('clinic-name')?.scrollIntoView({block:'start'}));
  },
  sync() {
    const url = new URL(location.href);
    url.searchParams.set('line',this.trackId);
    url.searchParams.set('anchor',this.anchorId);url.searchParams.set('radius',String(this.radius));
    if (this.activeId) url.searchParams.set('clinic',this.activeId); else url.searchParams.delete('clinic');
    history.replaceState(history.state,'',url);
  },
  pin(id) {
    if (this.compareIds.includes(id)) this.compareIds=this.compareIds.filter(item=>item!==id);
    else if (clinics.has(id) && this.compareIds.length<3) this.compareIds=[...this.compareIds,id];
    this.comparePick='';
  },
  compValue(clinic,id) {
    const first=clinic.anchors[0], record=this.records[clinic.id];
    switch(id){
      case 'anchor':return this.anchorName(first.id)+' · '+distance(first.meters);
      case 'opened':return clinic.openedOn || '자료 없음';
      case 'staff':return display(clinic.doctorCount,'명');
      case 'households':return display(clinic.housing.households,'세대');
      case 'competition':return display(clinic.competition.korean,'곳');
      case 'daily':return display(clinic.shops.daily,'곳');
      case 'rentArea':return publicFinance(clinic).rent.label;
      case 'rentUnit':return display(publicFinance(clinic).rent.series.find(floor=>floor.label==='2층')?.wonPerM2,'원/㎡·월');
      case 'ledgerMonth':return record ? record.salesMonth+' · '+(record.basis==='records'?'증빙 확인 입력':'견적·가정') : '미입력';
      case 'rent':return record ? display(Number(record.rentManwon),'만원') : '자료 없음';
      case 'sales':return record ? display(Number(record.salesManwon),'만원') : '자료 없음';
      case 'share':return record ? (Number(record.salesManwon)===0?'매출 0원 · 미산정':display(compareLedger(record).rentShare,'%')) : '자료 없음';
    }
  },
  loadForm() {
    this.form = {...emptyLedger(),...(this.drafts[this.activeId] || this.records[this.activeId] || {})};
    this.editingLedger = Boolean(this.drafts[this.activeId]);this.status='';
  },
  refreshSaved(event) {
    if (event.key!==null && !event.key.startsWith(ledgerPrefix)) return;
    this.records=readLedger();
    if (!this.editingLedger) this.loadForm();
  },
  save() {
    if (!this.liveRatio.valid) {this.status=this.liveRatio.reason;return;}
    const next={...this.records,[this.activeId]:{...this.form}};
    try {localStorage.setItem(ledgerPrefix+this.activeId,JSON.stringify(next[this.activeId]));}
    catch {this.status='브라우저에 저장하지 못했습니다. 입력한 값은 이 화면에 남아 있습니다.';return;}
    this.records=next;delete this.drafts[this.activeId];this.editingLedger=false;this.status='이 기기에 저장했습니다.';
  },
  erase() {
    if (!this.saved || !confirm(this.active.name+'의 월세·매출 입력값을 이 기기에서 지울까요?')) return;
    const next={...this.records};delete next[this.activeId];
    try {localStorage.removeItem(ledgerPrefix+this.activeId);} catch {this.status='브라우저의 기록을 지우지 못했습니다.';return;}
    this.records=next;delete this.drafts[this.activeId];this.loadForm();this.status='저장된 값을 지웠습니다.';
  },
}));

Alpine.start();

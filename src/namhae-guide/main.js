import Alpine from 'alpinejs';
import geo from '../namhae-regions.json';
import market from '../namhae-market.json';
import medical from '../namhae-clinics.json';
import brokers from '../namhae-brokers.json';
import institutionData from '../regional-guide/institution-data.json';
import {distanceMeters} from '../walking.js';
import {toLL,toXY} from '../map-projection.js';
import {inside,pathRings} from '../dong-boundary.js';
import {visitDirectory} from '../gimhae-guide/evaluation.js';
import {buildAreas,interpretation,officeRadii,rankAreas} from './analysis.js';
import {drawAreaMap} from './area-map.js';
import {providerLayers,buildingsFor,visitBuildings} from '../regional-guide/field-context.js';
import {orderDirectory} from '../regional-guide/context.js';
import {regionalSources,uniqueSources} from '../regional-guide/sources.js';
import {followGuideHash,sameGuideHash,showGuideSection} from '../regional-guide/navigation.js';
import '../regional-guide/comparison.js';
import '../regional-guide/decision.js';
import '../gimhae-guide/field-map.js';
import '../opening-guide/distribution-plot.js';
import '../opening-guide/style.css';
import '../opening-guide/distribution-plot.css';
import '../opening-guide/catalog.css';
import '../opening-guide/visit-survey.css';
import '../gimhae-guide/style.css';
import './style.css';

const towns = buildAreas(geo,market,medical);
const home = towns.find(t=>t.name==='남해읍');
const hall = {...geo.hall,id:'namhae-county-hall'};
const dataSources = uniqueSources([...Object.values(market.sources),medical.source,medical.coverage.nhis,medical.licensing.source,
  medical.coverage.legalRi,brokers.source,brokers.coordinateSources.brokerRegistry,...regionalSources('namhae')]);
const permitDate = medical.licensing.source.asOf;
const clinicDate = medical.source.asOf;
const directory = visitDirectory(medical);
const officeDirectory = directory.filter(r=>Array.isArray(r.coordinate))
  .map(r=>({...r,meters:distanceMeters(hall.coordinate,r.coordinate)})).sort((a,b)=>a.meters-b.meters);
const locatedOffices = brokers.offices.map(o=>({...o,sourceUrl:brokers.source.url,asOf:brokers.source.asOf}));
const officeCache = new Map();
const areaDirectory = new Map();
function rowsInArea(area,townName,riName) {
  if(!areaDirectory.has(area.code)){
    const center=toLL(...area.labelPoint);
    const rows=officeDirectory.filter(r=>
      r.town===townName && (!riName || r.ri===riName) || r.pointTown===townName && (!riName || r.pointRi===riName));
    areaDirectory.set(area.code,rows.map(r=>({...r,meters:distanceMeters(center,r.coordinate)})).sort((a,b)=>a.meters-b.meters));
  }
  return areaDirectory.get(area.code);
}
function fieldOffices(area,radius){
  const key = area ? area.code : radius;
  if(!officeCache.has(key)){
    let found;
    if(area){
      const rings=pathRings(area.path);
      found=locatedOffices.filter(o=>{
        const point=toXY(...o.coordinate);
        return rings.reduce((depth,ring)=>depth+Number(inside(point,ring)),0)%2===1;
      });
    }else found=locatedOffices.filter(o=>distanceMeters(hall.coordinate,o.coordinate)<=radius);
    officeCache.set(key,found);
  }
  return officeCache.get(key);
}
const format = new Intl.NumberFormat('ko-KR');
const rankings = new Map();
for (const kind of ['koreanClinic','clinic']) {
  rankings.set(kind,rankAreas(towns,kind));
  for (const town of towns) rankings.set(kind+town.code,rankAreas(town.villages,kind));
}
function initialSelection(){
  const query = new URLSearchParams(location.search);
  const town = towns.find(t=>t.code===query.get('town')) ?? home;
  const ri = town.villages.find(r=>r.code===query.get('ri'));
  const radius = Number(query.get('radius'));
  const explicitArea = towns.some(t=>t.code===query.get('town'));
  return {townCode:town.code,riCode:ri?.code ?? '',mapLevel:explicitArea?'ri':'town',
    fieldMode:query.get('view')==='office' || !explicitArea?'office':'area',
    kind:query.get('kind')==='clinic'?'clinic':'koreanClinic',radius:officeRadii.includes(radius)?radius:1000};
}

Alpine.data('namhaeGuide',()=>({
  ...initialSelection(),towns,hall,county:market.county,dataSources,officeRadii,permitDate,clinicDate,
  populationDate:market.sources.population.asOf,shopDate:market.sources.shops.asOf,brokers,
  countyFlow:Object.entries(institutionData.namhaeFlow.months).sort(([a],[b])=>b.localeCompare(a)),flowUrl:institutionData.namhaeFlow.url,
  scope:'all',status:'all',selected:'',mapFacilities:[],showIslands:false,geoSources:geo.sources,geoDate:geo.asOf,
  sameGuideHash,
  init(){this.$nextTick(()=>this.followHash());},
  followHash(){followGuideHash();},
  get town(){return towns.find(t=>t.code===this.townCode);},
  get area(){return this.town.villages.find(r=>r.code===this.riCode) || this.town;},
  get townRanks(){return rankings.get(this.kind);},
  get riRanks(){return rankings.get(this.kind+this.townCode);},
  get comparison(){return this.riCode ? this.riRanks : this.townRanks;},
  get result(){return this.comparison.find(r=>r.area.code===this.area.code);},
  get currentAdvice(){return interpretation(this.area,this.comparison,this.kind);},
  get label(){return this.kind==='koreanClinic'?'한의원':'정형·통증 신고 의원';},
  get areaEvents(){
    return medical.events.filter(e=>e.town===this.town.name && (!this.riCode || e.ri===this.area.name));
  },
  get ring(){return market.office.rings[this.radius];},
  get contacts(){
    if(this.fieldMode==='office')return brokers.rings[this.radius];
    const offices=this.fieldOffices.map(o=>({...o,meters:distanceMeters(this.fieldSite.coordinate,o.coordinate)}))
      .filter(o=>o.phone).sort((a,b)=>a.meters-b.meters);
    return {count:this.fieldOffices.length,callable:offices.length,offices:offices.slice(0,3)};
  },
  get boundaryNotes(){return medical.facilities.filter(r=>r.town===this.town.name && r.pointRi && r.ri!==r.pointRi &&
    (!this.riCode || r.ri===this.area.name || r.pointRi===this.area.name));},
  get within(){return officeDirectory.filter(row=>row.meters<=this.radius);},
  get permitEvents(){return medical.events.filter(e=>e.coordinate && distanceMeters(hall.coordinate,e.coordinate)<=this.radius);},
  get candidateRows(){return this.fieldMode==='office'?this.within:rowsInArea(this.area,this.town.name,this.riCode?this.area.name:null);},
  get candidateScope(){return this.fieldMode==='office'?'군청 직선 '+this.radiusText(this.radius):this.riCode?'법정리 전체':'읍·면 전체';},
  get candidateRank(){return this.fieldMode==='office'?'군청 출발점':this.rankLabel(this.result)+' · '+this.num(this.result.score,'점');},
  get candidateAdvice(){return this.fieldMode==='office'?'군청에서 북변리 생활상권을 걸어 본 뒤 아산리 주거지에서 같은 상권으로 들어오는 길을 확인하세요.':this.currentAdvice;},
  get shopCount(){return this.fieldMode==='office'?this.ring.shops:this.area.shops;},
  get officeSummary(){
    if(this.fieldMode!=='office')return null;
    const active=this.within.filter(r=>!r.closedOn);
    return {name:hall.name,radius:this.radius,korean:active.filter(r=>r.kind==='koreanClinic').length,
      western:active.filter(r=>r.kind==='clinic').length,shops:this.ring.shops};
  },
  get closureCount(){const events=this.fieldMode==='office'?this.permitEvents:this.areaEvents;return events.filter(e=>this.sameYear(e.closedOn)).length;},
  get decision(){
    const regional=this.fieldMode==='area';
    const overview=[{label:'비교 범위',value:this.candidateScope},{label:'등록 상가업소',value:this.num(this.shopCount,'곳')},
      {label:'지도에 위치가 있는 의료기관 이력',value:this.num(this.candidateRows.length,'곳')}];
    if(regional)overview.push({label:'등록 주민 · 65세 이상',value:this.num(this.area.population,'명')+' · '+this.num(this.area.age65Plus,'명')});
    const scores=regional && this.result.parts ? this.result.parts.map((v,i)=>({label:['등록 주민 규모','등록 생활상권 규모','인구 대비 동종 기관 공급 여지'][i],value:v.toFixed(1)+' / '+[45,35,20][i]+'점'})):
      [{label:'산정 기준',value:regional?'자료 부족으로 순위를 보류합니다.':'군청 반경은 출발점입니다. 읍·면과 리 순위는 같은 행정 단위끼리 비교합니다.'}];
    return {name:this.fieldSite.name,rank:this.candidateRank,overview,scores,visit:[
      {label:'첫 답사',value:this.candidateAdvice},{label:'호실 확인',value:'하차점부터 진료실까지 걸어 본 뒤 층·호 용도, 주차, 승강기와 총임차비를 확인하세요.'}]};
  },
  shown(r){return (this.scope==='all'||r.kind===this.scope) &&
    (this.status==='all'||(this.status==='closed'?Boolean(r.closedOn):this.isNew(r)));},
  order:'distance',
  get rows(){return orderDirectory(this.candidateRows.filter(r=>this.shown(r)),this.order);},
  get plotRadius(){
    if(this.fieldMode==='office')return this.radius;
    return Math.max(500,Math.ceil((this.candidateRows.at(-1)?.meters || 0)/500)*500);
  },
  get premises(){return buildingsFor('namhae',this.fieldSite,this.radius,this.fieldMode==='area'?this.area.code:null);},
  get mapLayers(){const layers=providerLayers('namhae',this.fieldSite,this.provider,this.radius);
    return {...layers,buildings:visitBuildings('namhae',this.fieldSite,this.radius,this.kind,this.premises,this.fieldMode==='area'?this.area.code:null),offices:this.fieldOffices};},
  get fieldSite(){
    if(this.fieldMode==='office')return hall;
    const area=this.area;
    return {id:area.code,name:this.riCode ? this.town.name+' '+area.name : area.name,
      coordinate:toLL(...area.labelPoint),boundary:{path:area.path,bounds:this.showIslands?area.bbox:area.mainBbox}};
  },
  get fieldRows(){return this.rows;},
  get fieldOffices(){return fieldOffices(this.fieldMode==='area'?this.area:null,this.radius);},
  get provider(){return officeDirectory.find(r=>r.id===this.selected) || directory.find(r=>r.id===this.selected);},
  get activeAreaClinics(){return this.area.rows.slice().sort((a,b)=>a.name.localeCompare(b.name,'ko'));},
  get regionRankLabel(){return this.riCode ? this.town.name+' '+this.town.villages.length+'개 리 안에서' : '남해군 10개 읍·면 중';},
  num(value,unit=''){return Number.isFinite(value)?format.format(value)+unit:'자료 없음';},
  pct(n,d){return Number.isFinite(n)&&d>0?(n*100/d).toFixed(1)+'%':'자료 없음';},
  mix(row){return Object.entries(row.mix || {}).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k,v])=>k+' '+this.num(v,'곳')).join(' · ') || '확인된 등록 업소 없음';},
  radiusText(n){return n===500?'500m':(n/1000)+'km';},
  distance(n){return n<1000?Math.round(n)+'m':(n/1000).toFixed(2)+'km';},
  sameYear(day){return Boolean(day && day.slice(0,4)===permitDate.slice(0,4) && day<=permitDate);},
  isNew(row){return !row.closedOn && this.sameYear(row.openedOn);},
  shortDate(day){return day?day.slice(2,4)+'. '+day.slice(5,7):'미확인';},
  rankLabel(r){return r.rank===null?'산정 보류':(r.tied?'공동 ':'')+r.rank+'위';},
  selectTown(code){if(!towns.some(t=>t.code===code))return;this.townCode=code;this.riCode='';this.mapLevel='ri';this.mapFacilities=[];this.changeField('area');},
  selectRi(code){if(code && !this.town.villages.some(r=>r.code===code))return;this.riCode=code;this.mapLevel='ri';this.mapFacilities=[];this.changeField('area');},
  changeField(mode){this.fieldMode=mode;this.selected='';this.sync();},
  pickCandidate(code){if(code==='office')this.selectHall();else this.selectTown(code);},
  readCandidate(code){this.pickCandidate(code);this.toReader();},
  showCandidateMap(){this.$nextTick(()=>showGuideSection('field-map'));},
  selectHall(){this.townCode=home.code;this.riCode='';this.mapFacilities=[];this.mapLevel='town';this.changeField('office');},
  toReader(){this.$nextTick(()=>showGuideSection('site-reader'));},
  chooseProvider(id,mode){this.fieldMode=mode;this.selected=id;this.sync();},
  setRadius(radius){if(!officeRadii.includes(Number(radius)))return;this.radius=Number(radius);this.selected='';this.sync();},
  setKind(kind){this.kind=kind;this.sync();},
  sync(){const url=new URL(location.href);url.searchParams.set('town',this.townCode);
    if(this.riCode)url.searchParams.set('ri',this.riCode);else url.searchParams.delete('ri');
    url.searchParams.set('kind',this.kind);url.searchParams.set('radius',this.radius);url.searchParams.set('view',this.fieldMode);history.replaceState(null,'',url);},
  drawArea(svg){
    const countyView = this.mapLevel==='town';
    const regions = countyView ? towns : this.town.villages;
    const countyBounds = this.showIslands ? geo.viewBox : (geo.mainViewBox || geo.viewBox);
    const localBounds = this.showIslands ? this.town.bbox : (this.town.mainBbox || this.town.bbox);
    const bounds = countyView ? countyBounds.trim().split(/\s+/).map(Number) : localBounds;
    drawAreaMap(svg,regions,bounds,countyView?this.townCode:this.riCode,hall,
      code=>{if(countyView)this.selectTown(code);else this.selectRi(code);this.toReader();},countyView?[]:this.area.rows,rows=>{
        this.mapFacilities=rows;
        if(rows.length===1)this.chooseAreaProvider(rows[0].id);
      });
  },
  chooseAreaProvider(id){this.scope='all';this.status='all';this.chooseProvider(id,'area');},
  drawDistribution(plot){const rows=this.rows;
    plot.setData(this.fieldSite,rows,this.plotRadius,rows.findIndex(r=>r.id===this.selected),r=>r.kind);},
}));
Alpine.start();

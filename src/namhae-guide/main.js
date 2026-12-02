import Alpine from 'alpinejs';
import geo from '../namhae-regions.json';
import market from '../namhae-market.json';
import medical from '../namhae-clinics.json';
import brokers from '../namhae-brokers.json';
import {distanceMeters} from '../walking.js';
import {visitDirectory} from '../gimhae-guide/evaluation.js';
import {buildAreas,interpretation,officeRadii,rankAreas} from './analysis.js';
import {drawAreaMap} from './area-map.js';
import '../gimhae-guide/field-map.js';
import '../opening-guide/distribution-plot.js';
import '../opening-guide/style.css';
import '../opening-guide/distribution-plot.css';
import '../gimhae-guide/style.css';
import './style.css';

const towns = buildAreas(geo,market,medical);
const home = towns.find(t=>t.name==='남해읍');
const hall = {...geo.hall,id:'namhae-county-hall'};
const dataSources = [...Object.values(market.sources),medical.source,medical.coverage.nhis,medical.licensing.source,
  medical.coverage.legalRi,brokers.source,brokers.coordinateSources.brokerRegistry];
const permitDate = medical.licensing.source.asOf;
const clinicDate = medical.source.asOf;
const officeDirectory = visitDirectory(medical).filter(r=>Array.isArray(r.coordinate))
  .map(r=>({...r,meters:distanceMeters(hall.coordinate,r.coordinate)})).sort((a,b)=>a.meters-b.meters);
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
  return {townCode:town.code,riCode:ri?.code ?? '',mapLevel:ri || query.has('town') ? 'ri':'town',
    kind:query.get('kind')==='clinic'?'clinic':'koreanClinic',radius:officeRadii.includes(radius)?radius:1000};
}

Alpine.data('namhaeGuide',()=>({
  ...initialSelection(),towns,hall,county:market.county,dataSources,officeRadii,permitDate,clinicDate,
  populationDate:market.sources.population.asOf,shopDate:market.sources.shops.asOf,brokers,
  scope:'all',status:'all',selected:'',mapFacilities:[],showIslands:false,fieldOpen:false,geoSources:geo.sources,geoDate:geo.asOf,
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
  get contacts(){return brokers.rings[this.radius];},
  get boundaryNotes(){return medical.facilities.filter(r=>r.town===this.town.name && r.pointRi && r.ri!==r.pointRi &&
    (!this.riCode || r.ri===this.area.name || r.pointRi===this.area.name));},
  get within(){return officeDirectory.filter(row=>row.meters<=this.radius);},
  get permitEvents(){return medical.events.filter(e=>e.coordinate && distanceMeters(hall.coordinate,e.coordinate)<=this.radius);},
  get rows(){return this.within.filter(r=>(this.scope==='all'||r.kind===this.scope) &&
    (this.status==='all'||(this.status==='closed'?r.closedOn:this.isNew(r))));},
  get provider(){return this.rows.find(r=>r.id===this.selected);},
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
  selectTown(code){this.townCode=code;this.riCode='';this.mapLevel='ri';this.mapFacilities=[];this.sync();},
  selectRi(code){this.riCode=code===this.riCode?'':code;this.mapLevel='ri';this.mapFacilities=[];this.sync();},
  setRadius(radius){this.radius=Number(radius);this.selected='';this.sync();},
  setKind(kind){this.kind=kind;this.sync();},
  goOffice(){this.selectTown(home.code);this.selectRi(home.villages.find(v=>v.name==='서변리').code);},
  sync(){const url=new URL(location.href);url.searchParams.set('town',this.townCode);
    if(this.riCode)url.searchParams.set('ri',this.riCode);else url.searchParams.delete('ri');
    url.searchParams.set('kind',this.kind);url.searchParams.set('radius',this.radius);history.replaceState(null,'',url);},
  drawArea(svg){
    const countyView = this.mapLevel==='town';
    const regions = countyView ? towns : this.town.villages;
    const countyBounds = this.showIslands ? geo.viewBox : (geo.mainViewBox || geo.viewBox);
    const localBounds = this.showIslands ? this.town.bbox : (this.town.mainBbox || this.town.bbox);
    const bounds = countyView ? countyBounds.trim().split(/\s+/).map(Number) : localBounds;
    drawAreaMap(svg,regions,bounds,countyView?this.townCode:this.riCode,hall,
      code=>countyView?this.selectTown(code):this.selectRi(code),countyView?[]:this.area.rows,rows=>{this.mapFacilities=rows;});
  },
  drawDistribution(plot){const rows=this.rows;
    plot.setData(hall,rows,this.radius,rows.findIndex(r=>r.id===this.selected),r=>r.kind);},
}));
Alpine.start();

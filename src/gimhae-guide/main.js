import Alpine from 'alpinejs';
import transit from '../gimhae-transit.json';
import clinics from '../gimhae-clinics.json';
import trade from '../gimhae-shops.json';
import housing from '../gimhae-catchment.json';
import brokers from '../gimhae-brokers.json';
import {defaultRadius,guideRadii,radiusLabel} from '../opening-guide/radii.js';
import {distanceMeters} from '../walking.js';
import {evaluateCatchments,localRanking,visitDirectory,visitNotes} from './evaluation.js';
import {providerLayers,buildingsFor,visitBuildings} from '../regional-guide/field-context.js';
import {orderDirectory} from '../regional-guide/context.js';
import {regionalSources,uniqueSources} from '../regional-guide/sources.js';
import '../regional-guide/comparison.js';
import './field-map.js';
import '../opening-guide/distribution-plot.js';
import '../opening-guide/style.css';
import '../opening-guide/distribution-plot.css';
import './style.css';

const sites = evaluateCatchments(transit,clinics,trade,housing);
const byId = new Map(sites.map(site=>[site.id,site]));
const home = byId.get('gayadae');
const routeLayout = {
  gayadae:[10,36], jangsin:[31,36], yeonji:[51,57], suro:[86,57], jinyeong:[79,16],
};
const permitDate = clinics.licensing.source.asOf;
const reportYear = permitDate.slice(0,4);
const registeredThisYear = day => typeof day==='string' && day.startsWith(reportYear+'-') && day<=permitDate;
const directory = visitDirectory(clinics);
const localDirectory = new Map(sites.map(site=>[site.id,directory.map(row=>({...row,meters:distanceMeters(row.coordinate,site.coordinate)}))
  .filter(row=>row.meters<=Math.max(...guideRadii)).sort((a,b)=>a.meters-b.meters || a.name.localeCompare(b.name,'ko'))]));
const sources = uniqueSources([clinics.source,clinics.coverage.nhis,clinics.licensing.source,trade.source,...Object.values(housing.sources),
  ...transit.sources,brokers.source,...regionalSources('gimhae')]).map(s=>({title:s.label || s.name,date:s.asOf || s.checkedOn,url:s.url}));
const number = new Intl.NumberFormat('ko-KR');
const results = new Map();
for (const radius of guideRadii) for (const practice of ['korean','western']) {
  results.set(practice+radius,localRanking(sites,practice,radius));
}
function defaultSelection() {
  const query = new URLSearchParams(location.search);
  const radius = Number(query.get('radius'));
  return {id:byId.has(query.get('site')) ? query.get('site') : home.id,
    radius:guideRadii.includes(radius) ? radius : defaultRadius,practice:query.get('practice')==='western'?'western':'korean'};
}

Alpine.data('gimhaeGuide',()=>({
  ...defaultSelection(),sites,school:transit.school,sources,guideRadii,routeLayout,
  preview:null,selected:null,scope:'all',status:'all',order:'distance',note:'',saveMessage:'',permitDate,
  clinicDate:clinics.source.asOf,shopDate:trade.source.asOf,brokerDate:brokers.source.asOf,
  housingNote:housing.coverage,rosterDate:clinics.coverage.nhis.checkedOn,licensingUrl:clinics.coverage.licensingUrl,
  init(){this.loadNote();},
  get site(){return byId.get(this.id);},
  get advice(){return visitNotes[this.id];},
  get ranked(){return results.get(this.practice+this.radius);},
  get score(){return this.ranked.find(s=>s.siteId===this.id);},
  get previewScore(){return this.ranked.find(s=>s.siteId===this.preview) || this.score;},
  get ring(){return this.site.rings[this.radius];},
  get apartments(){return this.site.housing[this.radius];},
  get shops(){return trade.sites[this.id][this.radius];},
  get offices(){return brokers.sites[this.id][this.radius];},
  get localRows(){return localDirectory.get(this.id).filter(r=>r.meters<=this.radius);},
  get events(){return clinics.events.filter(e=>e.coordinate && distanceMeters(e.coordinate,this.site.coordinate)<=this.radius);},
  get rows(){return orderDirectory(this.localRows.filter(r=>(this.scope==='all' || this.scope===r.kind) &&
    (this.status==='all' || (this.status==='closed'?Boolean(r.closedOn):this.isNew(r)))),this.order);},
  get premises(){return buildingsFor('gimhae',this.site,this.radius);},
  get mapLayers(){return {...providerLayers('gimhae',this.site,this.provider,this.radius),
    buildings:visitBuildings('gimhae',this.site,this.radius,this.practice,this.premises),offices:this.offices.offices};},
  get provider(){return this.rows.find(r=>r.id===this.selected);},
  drawDistribution(plot){
    const rows=this.rows;
    plot.setData(this.site,rows,this.radius,rows.findIndex(row=>row.id===this.selected),row=>row.kind);
  },
  get newCount(){return this.events.filter(e=>registeredThisYear(e.openedOn)).length;},
  get closedCount(){return this.events.filter(e=>registeredThisYear(e.closedOn)).length;},
  get localMix(){return Object.entries(this.shops.mix).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name,n])=>name+' '+number.format(n)+'곳').join(' · ');},
  get schoolMeters(){return distanceMeters(home.coordinate,[this.school.lng,this.school.lat]);},
  get anchorDistance(){return distanceMeters(home.coordinate,this.site.coordinate);},
  get sensitivity(){
    if(this.id==='jinyeong')return '현 KTX 역사 앞 등록 업소와 읍내 상권은 별도로 비교하세요.';
    return guideRadii.map(r=>radiusLabel(r)+' '+this.rankText(results.get(this.practice+r).find(s=>s.siteId===this.id))).join(' · ');
  },
  number(value,unit=''){return Number.isFinite(value)?number.format(value)+unit:'자료 없음';},
  radiusLabel,rankText(row){return row.comparison?'KTX 비교':row.rank==null?'산정 보류':(row.tied?'공동 ':'')+row.rank+'위';},
  distance(m){return m<1000?Math.round(m)+'m':(m/1000).toFixed(1)+'km';},
  isNew(row){return !row.closedOn && registeredThisYear(row.openedOn);},
  shortDate(date){return date ? date.slice(2,4)+'. '+date.slice(5,7) : '개설일 미확인';},
  label(row){return row.kind==='koreanClinic'?'한의원':row.departments.join('·')+' 신고 의원';},
  read(id,scroll=false){if(!byId.has(id))return;this.id=id;this.selected=null;this.preview=null;this.scope='all';this.status='all';this.sync();this.loadNote();
    if(scroll)this.$nextTick(()=>document.querySelector('#analysis-title').scrollIntoView({block:'start'}));},
  setRadius(r){if(!guideRadii.includes(r))return;this.radius=r;this.selected=null;this.preview=null;this.sync();},
  setPractice(p){this.practice=p;this.preview=null;this.sync();},
  sync(){const url=new URL(location.href);url.searchParams.set('site',this.id);url.searchParams.set('radius',this.radius);
    url.searchParams.set('practice',this.practice);history.replaceState(null,'',url);},
  loadNote(){try{this.note=localStorage.getItem('gimhae-visit:'+this.id) || '';}catch{this.note='';}this.saveMessage='';},
  writeNote(){try{localStorage.setItem('gimhae-visit:'+this.id,this.note);this.saveMessage='이 기기에 저장했습니다.';}
    catch{this.saveMessage='이 브라우저에서는 저장할 수 없습니다.';}},
}));
window.Alpine=Alpine;
Alpine.start();

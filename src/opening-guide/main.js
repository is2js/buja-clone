import Alpine from 'alpinejs';
import guideData from '../opening-guide-data.json';
import {siteAdvice, fieldPlaybook, fieldSources, firstVisits} from '../opening-guide-analysis.js';
import '../opening-guide-rent.js';
import './style.css';

const stops = [
  ['gwanggyo','광교',8,68], ['gwanggyo-jungang','광교중앙',27,68],
  ['sanghyeon','상현',46,68], ['seongbok','성복',65,68], ['suji-gu-office','수지구청',84,68],
  ['dongcheon','동천',85,177], ['migeum','미금',65,177], ['jeongja','정자',45,177], ['pangyo','판교',24.5,177],
].map(([id,label,x,y])=>({id,label,x,y,transfer:id==='migeum'||id==='jeongja'}));

const practices = ['western','korean'];
const num = new Intl.NumberFormat('ko-KR');
const candidates = guideData.sites;
const byId = new Map(candidates.map(site=>[site.id,site]));
const benchmarks = guideData.comparisonSites || [];
const benchmarkIds = new Set(benchmarks.map(site=>site.id));
const sourceDates = Object.fromEntries(guideData.sources.map(source=>[source.id,source.asOf]));

function adviceFor(site) {
  const stop = stops.find(s=>s.id===site.id);
  return siteAdvice[site.id] || siteAdvice[site.name] || siteAdvice[stop?.label || '대장동'] || {};
}
function coordValid(point) {
  return Array.isArray(point) && point.length===2 && point.every(Number.isFinite);
}
function category(row) {
  if (!row) return '';
  if (row.kind==='koreanClinic') return 'oriental';
  if (row.orthopedics && row.pain) return 'both';
  return row.orthopedics ? 'ortho' : 'pain';
}
const pointNames={oriental:'한의원',ortho:'정형외과 신고 의원',pain:'마취통증의학과 신고 의원',both:'정형·통증 모두 신고한 의원'};
const pointColors={oriental:'#76d7bd',ortho:'#de9583',pain:'#b6a4dd',both:'#e2c367'};
const circleCenter = [130,120], plotRadius = 101;
function renderDistribution(svg, site, rows, radius, selectedIndex) {
  if (!svg) return;
  const ns='http://www.w3.org/2000/svg';
  const node = (tag,attributes,content) => {
    const item=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attributes)) item.setAttribute(key,String(value));
    if(content!=null) item.textContent=content;
    return item;
  };
  const frag=document.createDocumentFragment();
  const [cx,cy]=circleCenter;
  const add=(tag,attrs,text)=>frag.append(node(tag,attrs,text));
  for(const share of [.5,1]) add('circle',{cx,cy,r:share*plotRadius,class:'plot-ring'});
  add('path',{d:'M24 120H236 M130 14V226', class:'plot-axes'});
  add('text',{x:130,y:12,'text-anchor':'middle',class:'plot-caption'},'북');
  add('text',{x:240,y:123,class:'plot-caption'},'동');
  add('text',{x:228,y:222,'text-anchor':'end',class:'plot-caption'},radius===500?'500m':'1km');
  if(coordValid(site.coordinate)) {
    const [lng,lat]=site.coordinate;
    const latScale=6371008.8*Math.PI/180;
    const lonScale=latScale*Math.cos(lat*Math.PI/180);
    const project=([x,y])=>[cx+(x-lng)*lonScale/radius*plotRadius,cy-(y-lat)*latScale/radius*plotRadius];
    for (const [i,place] of rows.entries()) {
      if (!coordValid(place.coordinate)) continue;
      const [x,y]=project(place.coordinate);
      const dot=node('circle',{cx:x,cy:y,r:3.4,fill:pointColors[category(place)],'fill-opacity':.88,stroke:'#09191c','stroke-width':.95});
      dot.append(node('title',{},place.name));
      frag.append(dot);
      if (i===selectedIndex) add('circle',{cx:x,cy:y,r:6.3,fill:'none',stroke:'#fff3d3','stroke-width':1.7});
    }
  }
  add('path',{d:'M130 114L136 120L130 126L124 120Z',fill:'#ffda80',stroke:'#142225','stroke-width':1.5});
  svg.replaceChildren(frag);
}

Alpine.data('openingGuide',()=>{
  const params=new URLSearchParams(location.search);
  const initialPractice=practices.includes(params.get('practice'))?params.get('practice'):'western';
  const initialSite=byId.get(params.get('site')) || byId.get(firstVisits[initialPractice]?.[0]?.id) || candidates[0];
  const sourceRows=[...(guideData.sources || []),...fieldSources];
  return {
    sites:candidates, allSites:[...candidates,...benchmarks], routeStops:stops,
    playbook:fieldPlaybook, dates:sourceDates,
    allSources:sourceRows.filter((s,i)=>s?.label && /^https?:\/\//.test(s.url || '') && sourceRows.findIndex(p=>p.url===s.url && p.label===s.label)===i),
    city:'', siteId:initialSite.id, practice:initialPractice,
    radius:params.get('radius')==='1000'?1000:500, pointIndex:-1, section:'analysis',
    init(){this.updateSection(); this.$nextTick(()=>this.draw());},
    updateSection(){const id=location.hash.slice(1);this.section=['compare','visit'].includes(id)?id:'analysis';},
    get recommended(){return firstVisits[this.practice].map(item=>({...item,name:byId.get(item.id)?.name || item.id}));},
    get site(){return byId.get(this.siteId);},
    get advice(){return adviceFor(this.site);},
    get visibleSites(){return this.sites.filter(s=>!this.city || s.area.includes(this.city));},
    get ring(){return this.site.rings?.[this.radius] || {};},
    get radiusLabel(){return this.radius===1000?'1km':'500m';},
    get nearbyRows(){
      return (this.site.nearby || []).filter(row=>Number.isFinite(row.meters) && row.meters<=this.radius &&
        (this.practice==='korean' ? row.kind==='koreanClinic' : row.kind==='clinic' && (row.orthopedics || row.pain)));
    },
    get activePoint(){return this.nearbyRows[this.pointIndex];},
    get medicalMetrics(){
      const r=this.ring;
      return (this.practice==='korean'?
        [['한의원',r.korean],['정형·통증 의원',r.musculoskeletal],['약국',r.pharmacies]]:
        [['정형·통증 의원',r.musculoskeletal],['정형외과 신고',r.ortho],['통증의학과 신고',r.pain]])
        .map(([label,value])=>({label,value}));
    },
    get medicalNote(){
      const r=this.ring;
      if(this.practice==='korean') return '한의원은 같은 종별의 등록 기관입니다. 정형·통증 의원은 근골격계 환자가 함께 고려할 수 있는 주변 의원입니다.';
      const overlap=r.both==null?'':('이 중 '+this.unit(r.both,'곳')+'은 두 과목을 모두 신고했습니다. ');
      return overlap+'신고 진료과목 기준이며 실제 주력 진료와 차이가 있을 수 있습니다.';
    },
    isBenchmark(row){return benchmarkIds.has(row.id);},
    number(n){return Number.isFinite(n)?num.format(n):'—';},
    unit(n,u){return Number.isFinite(n)?num.format(n)+u:'자료 없음';},
    distance(n){return Number.isFinite(n)?num.format(n)+'m':'';},
    prose(value){return Array.isArray(value)?value.join(' '):value || '';},
    pointClass:category,
    pointLabel(row){return pointNames[category(row)] || '';},
    stopStyle(stop){return {left:stop.x+'%',top:(stop.y/240*100)+'%'};},
    mapLink(name,p){if(!coordValid(p))return '';return 'https://map.kakao.com/link/map/'+encodeURIComponent(name || '기준점')+','+p[1]+','+p[0];},
    persist(){const u=new URL(location.href);u.searchParams.set('site',this.siteId);u.searchParams.set('practice',this.practice);u.searchParams.set('radius',String(this.radius));history.replaceState(history.state,'',u);},
    draw(){renderDistribution(this.$refs.distributionMap,this.site,this.nearbyRows,this.radius,this.pointIndex);},
    changed(){this.pointIndex=-1;this.persist();this.draw();},
    pick(id){const next=byId.get(id);if(!next)return;if(this.city && !next.area.includes(this.city))this.city='';this.siteId=id;this.changed();},
    readSite(id){
      this.pick(id);
      this.$nextTick(()=>{const heading=document.getElementById('site-name');heading.setAttribute('tabindex','-1');heading.focus({preventScroll:true});document.getElementById('site-reader').scrollIntoView({block:'start'});});
    },
    setPractice(p){if(practices.includes(p)){this.practice=p;this.changed();}},
    setRadius(r){if(r===500 || r===1000){this.radius=r;this.changed();}},
    applyCity(){if(!this.visibleSites.some(s=>s.id===this.siteId) && this.visibleSites.length)this.pick(this.visibleSites[0].id);},
    selectPoint(i){this.pointIndex=this.pointIndex===i?-1:i;this.draw();},
  };
});
Alpine.start();

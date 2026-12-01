import Alpine from 'alpinejs';
import '../facility-footfall.js';
import guideData from '../opening-guide-data.json';
import catchments from './candidate-catchments.json';
import trafficData from './station-traffic.json';
import staffingData from './staffing-rings.json';
import {stationTrafficFor, trafficVolume, trafficCoverage} from './station-ridership.js';
import {housingText, housingCoverage} from './candidate-housing.js';
import {siteAdvice, fieldPlaybook, fieldSources} from '../opening-guide-analysis.js';
import '../opening-guide-rent.js';
import {rankOpeningSites, rankingMethod, reportedRevenue, painFieldChecks, rankLabel, scoreLabel, partLabel} from './ranking.js';
import {decisionPanel} from './decision-panel.js';
import {buildSiteDecision} from './site-decision.js';
import './decision-panel.css';
import './linked-map.js';
import {clinicPreviewLines, clinicPreviewText, renderClinicPreview, is2026ClinicOpening} from '../clinic-marker-label.js';
import {visitRooms} from './visit-rooms.js';
import {firstShopStop} from './first-shop-stop.js';
import './field-walk.js';
import {companionBrief, tourNeighbors} from './companion-tour.js';
import './visit-survey.css';
import './style.css';
import {catalogLineColors, catalogLines, compactOpeningMonth} from './catalog.js';
import './catalog.css';
import {helpLink} from './help-links.js';
import {diagramStops,routes} from './route-diagram.js';
import {sitePremises} from './site-premises.js';
import {practicalChecks} from './practical-review.js';
import './site-premises.css';
import './practical-review.css';

const practices = ['western','korean'];
const num = new Intl.NumberFormat('ko-KR');
const benchmarks = guideData.comparisonSites || [];
const sourceDates = Object.fromEntries(guideData.sources.map(source=>[source.id,source.asOf]));
const candidates = [...guideData.sites, ...benchmarks].map(site=>({...site, housing:catchments.sites[site.id],
  staffing:{...staffingData.sites[site.id],asOf:staffingData.asOf,facilityAsOf:sourceDates.hira,sourceUrl:staffingData.sourceUrl},
  traffic:stationTrafficFor(site,trafficData)}));
const byId = new Map(candidates.map(site=>[site.id,site]));
const rankTables = new Map();
function rankTable(practice,radius,basis) {
  const key=[practice,radius,basis].join('/');
  if(!rankTables.has(key))rankTables.set(key,rankOpeningSites(candidates,practice,radius,basis));
  return rankTables.get(key);
}
const stops = diagramStops(candidates);
const listBatch = 25;
function coordValid(point) {
  return Array.isArray(point) && point.length===2 && point.every(Number.isFinite);
}
function category(row) {
  if (!row) return '';
  if (row.kind==='koreanClinic') return 'oriental';
  if (row.kind==='koreanHospital') return 'koreanHospital';
  if (row.kind==='hospital') return 'hospital';
  if (row.orthopedics && row.pain) return 'both';
  if (row.orthopedics) return 'ortho';
  return row.pain ? 'pain' : 'clinic';
}
const pointNames={oriental:'한의원',ortho:'정형외과 신고 의원',pain:'마취통증의학과 신고 의원',both:'정형·통증 모두 신고한 의원',clinic:'기타 의원',koreanHospital:'한방병원',hospital:'병원급'};
const pointColors={oriental:'#76d7bd',ortho:'#de9583',pain:'#b6a4dd',both:'#e2c367',clinic:'#d8cfc1',koreanHospital:'#71b7d2',hospital:'#8ca6d7'};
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
  const frame=svg.parentElement, tooltip=frame.querySelector('.distribution-tooltip');
  tooltip.hidden=true;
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
    const locations=new Map();
    for (const [i,place] of rows.entries()) {
      if (!coordValid(place.coordinate)) continue;
      const key=place.coordinate.join(',');
      if (!locations.has(key)) locations.set(key,[]);
      locations.get(key).push({place,index:i});
    }
    // Put padded targets behind every visible dot so a neighbour's padding
    // cannot cover the clinic under the cursor on a dense map.
    const hitLayer=node('g',{'aria-hidden':'true'});
    frag.append(hitLayer);
    for (const group of locations.values()) {
      const {place}=group[0], [x,y]=project(place.coordinate);
      const lines=clinicPreviewLines(group.map(item=>item.place));
      const label=clinicPreviewText(lines);
      const marker=node('g',{class:'distribution-point',tabindex:0,role:'button','aria-label':label});
      const hit=node('circle',{cx:x,cy:y,r:8,fill:'transparent',cursor:'pointer'});
      hitLayer.append(hit);
      const dot=node('circle',{class:'distribution-dot',cx:x,cy:y,r:3.4,fill:pointColors[category(place)],stroke:'#09191c','stroke-width':.95});
      marker.append(dot);
      const show=()=>{
        renderClinicPreview(tooltip,lines);
        tooltip.hidden=false;
        const box=frame.getBoundingClientRect(), point=dot.getBoundingClientRect();
        const left=point.left+point.width/2-box.left-tooltip.offsetWidth/2;
        tooltip.style.left=Math.max(4,Math.min(left,box.width-tooltip.offsetWidth-4))+'px';
        const above=point.top-box.top-tooltip.offsetHeight-6;
        tooltip.style.top=(above>=0?above:point.bottom-box.top+6)+'px';
      };
      const hide=()=>{tooltip.hidden=true;};
      for (const target of [hit,marker]) {
        target.addEventListener('pointerenter',show);
        target.addEventListener('pointerleave',hide);
        target.addEventListener('click',show);
      }
      marker.addEventListener('focus',show);
      marker.addEventListener('blur',hide);
      marker.addEventListener('keydown',event=>{
        if (event.key==='Escape') hide();
        if (event.key==='Enter'||event.key===' ') {event.preventDefault();show();}
      });
      frag.append(marker);
      if (group.some(item=>item.index===selectedIndex)) add('circle',{cx:x,cy:y,r:6.3,fill:'none',stroke:'#fff3d3','stroke-width':1.7,'pointer-events':'none'});
    }
  }
  add('path',{d:'M130 114L136 120L130 126L124 120Z',fill:'#ffda80',stroke:'#142225','stroke-width':1.5,'pointer-events':'none'});
  svg.replaceChildren(frag);
}

const siteReports = new Map();
function getSiteReport(siteId, practice, radius, basis) {
  const key = [siteId,practice,radius,basis].join('/');
  if (!siteReports.has(key)) {
    const otherRadius = radius===500 ? 1000 : 500;
    const forRadius = value => rankTable(practice,value,basis).find(row=>row.siteId===siteId);
    siteReports.set(key, buildSiteDecision({
      site:byId.get(siteId), practice, radius, rank:forRadius(radius), otherRank:forRadius(otherRadius),
      advice:siteAdvice[siteId], dates:sourceDates,
    }));
  }
  return siteReports.get(key);
}

Alpine.data('decisionPanel',decisionPanel);
Alpine.data('visitRooms',visitRooms);
Alpine.data('sitePremises',sitePremises);
Alpine.data('firstShopStop',firstShopStop);
Alpine.data('openingGuide',()=>{
  const params=new URLSearchParams(location.search);
  const initialPractice = practices.includes(params.get('practice')) ? params.get('practice') : 'korean';
  const initialRadius = params.get('radius')==='1000' ? 1000 : 500;
  const initialBasis=params.get('basis')==='station'?'station':'integrated';
  const initialRanking = rankTable(initialPractice,initialRadius,initialBasis);
  const initialSite = byId.get(params.get('site')) || byId.get(initialRanking[0].siteId);
  const sourceRows = [...guideData.sources, ...catchments.sources, ...trafficData.sources, ...fieldSources];
  const openingCutoff = new Date(sourceDates.hira+'T00:00:00Z');
  openingCutoff.setUTCFullYear(openingCutoff.getUTCFullYear()-2);
  const openingStart = openingCutoff.toISOString().slice(0,10);
  return {
    sites:candidates, allSites:candidates, routeStops:stops, railRoutes:routes,
    playbook:fieldPlaybook, dates:sourceDates, rankingMethod, reportedRevenue, painFieldChecks, categoryLabels:pointNames,
    allSources:sourceRows.filter((s,i)=>s?.label && /^https?:\/\//.test(s.url || '') && sourceRows.findIndex(p=>p.url===s.url && p.label===s.label)===i),
    city:'', siteId:initialSite.id, practice:initialPractice, basis:initialBasis, scoreId:initialSite.id, rankExpanded:false, rankingOpen:false,
    radius:initialRadius, pointIndex:-1, selectedHousing:null, section:'ranking', directoryScope:'pain', pointOrder:'distance', listLimit:listBatch,
    init(){this.updateSection(); this.$nextTick(()=>this.draw());},
    updateSection(){
      const target=location.hash.slice(1);
      const scoreTarget=target==='rank-scorecard' || target==='score-practice';
      this.section=scoreTarget ? 'ranking' : target;
      if(this.section==='ranking'){
        this.rankingOpen=true;
        if(scoreTarget) this.$nextTick(()=>document.getElementById(target)?.scrollIntoView({block:'start'}));
      }else if(target==='lease-break-even'){
        this.$nextTick(()=>document.getElementById(target)?.openCalculator());
      }else if(target==='nearby-institutions'){
        this.directoryScope='all';
      }else if(!target){
        this.rankingOpen=false;
      }
    },
    get ranks(){return rankTable(this.practice,this.radius,this.basis);},
    get basisLabel(){return this.basis==='station'?'역세권 비교':'전체 후보 통합';},
    get firstVisits(){return this.ranks.filter(row=>row.rank!=null && row.rank <= 3);},
    get visitOrder(){return tourNeighbors(this.ranks,this.siteId);},
    get companionBrief(){
      const otherRadius=this.radius===500 ? 1000 : 500;
      const row=this.ranks.find(r=>r.siteId===this.siteId);
      const alternate=rankTable(this.practice,otherRadius,this.basis).find(r=>r.siteId===this.siteId);
      return companionBrief(this.site,this.radius,this.practice,row,alternate,this.ranks.filter(r=>r.rank!=null).length);
    },
    openTour(id){
      if(!id)return;
      this.pick(id);
      const url=new URL(location.href);
      url.hash='companion-tour';
      history.replaceState(history.state,'',url);
      this.updateSection();
      this.$nextTick(()=>{
        document.getElementById('tour-title').focus({preventScroll:true});
        document.getElementById('companion-tour').scrollIntoView({block:'start'});
      });
    },
    usageGuide(topic,from) {
      return helpLink(topic,{site:this.siteId,practice:this.practice,radius:this.radius,basis:this.basis},from);
    },
    showShopStop(id){
      const map=document.getElementById('survey-map');
      map.focusShopArea(id);
    },
    get rankingCandidates(){return this.basis==='station'?this.ranks.filter(row=>byId.get(row.siteId).anchorType!=='bus'):this.ranks;},
    get displayedRanks(){
      return this.rankExpanded ? this.rankingCandidates : this.rankingCandidates.filter(row=>row.rank!==null && row.rank<=5);
    },
    get scoreCard(){return this.ranks.find(row=>row.siteId===this.scoreId) || this.ranks[0];},
    get scoreChecks(){return practicalChecks(byId.get(this.scoreCard.siteId),this.practice,this.radius,sourceDates);},
    practicalKey(id){return id==='direct' || id==='housing';},
    checkHref(siteId,target){
      const url=new URL(location.href);
      url.searchParams.set('site',siteId);
      url.searchParams.set('radius',this.radius);
      url.searchParams.set('practice',this.practice);
      if(this.basis==='station')url.searchParams.set('basis','station');else url.searchParams.delete('basis');
      url.hash=target;
      return url.href;
    },
    openCheck(event,id,target){
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
      event.preventDefault();
      this.pick(id);
      if(target==='nearby-institutions' && this.directoryScope!=='all')this.setScope('all');
      history.replaceState(history.state,'',this.checkHref(id,target));
      this.updateSection();
      this.$nextTick(()=>{
        const element=document.getElementById(target);
        if(target!=='lease-break-even')element.focus({preventScroll:true});
        element.scrollIntoView({block:'start'});
      });
    },
    get radiusComparison(){
      const otherRadius=this.radius===500?1000:500;
      const row=rankTable(this.practice,otherRadius,this.basis).find(r=>r.siteId===this.scoreCard.siteId);
      return (otherRadius===1000?'1km':'500m')+'로 보면 '+rankLabel(row)+(row.score==null?'':' · '+scoreLabel(row)+'점');
    },
    get supplyComparison(){
      const site=byId.get(this.scoreCard.siteId);
      const field=this.practice==='korean'?'korean':'musculoskeletal';
      const label=this.practice==='korean'?'한의원':'정형·통증 신고 의원';
      return label+'은 500m 안 '+this.unit(site.rings[500][field],'곳')+', 1km 안 '+this.unit(site.rings[1000][field],'곳')+'입니다.';
    },
    get siteRankText(){
      const row=this.ranks.find(row=>row.siteId===this.siteId);
      return this.basisLabel+' · '+this.practiceLabel+' · '+this.radiusLabel+' · '+rankLabel(row)+(row.score==null?'':' · '+scoreLabel(row)+'점');
    },
    get practiceLabel(){return this.practice==='western'?'정형·통증 의원':'통증 한의원';},
    rankLabel, scoreLabel, partLabel,
    toggleRanks(){this.rankExpanded=!this.rankExpanded;},
    openScore(id){
      this.pick(id);
      if(matchMedia('(max-width:740px)').matches) this.$nextTick(()=>document.getElementById('rank-scorecard').focus());
    },
    get site(){return byId.get(this.siteId);},
    get advice(){return siteAdvice[this.siteId];},
    get siteDecision(){return getSiteReport(this.siteId,this.practice,this.radius,this.basis);},
    get preparationStages(){return [...new Set(this.siteDecision.checks.map(check=>check.stage))];},
    get visibleSites(){return this.sites.filter(s=>!this.city || s.area.includes(this.city));},
    catalogLines, catalogLineColors, compactOpeningMonth, is2026ClinicOpening,
    catalogRank(id){return this.rankLabel(this.ranks.find(row=>row.siteId===id));},
    get ring(){return this.site.rings?.[this.radius] || {};},
    get housing(){return this.site.housing?.[this.radius];},
    housingText, housingCoverage, trafficVolume, trafficCoverage,
    get radiusLabel(){return this.radius===1000?'1km':'500m';},
    get scopeLabel(){return this.directoryScope==='all'?'병·의원 전체':this.directoryScope==='practice'?this.practiceLabel:'한의원 + 정형·통증 의원';},
    get nearbyRows(){
      const rows = this.site.nearby.filter(row=>{
        if (!Number.isFinite(row.meters) || row.meters>this.radius) return false;
        if (this.directoryScope==='all') return true;
        const korean = row.kind==='koreanClinic';
        const western = row.kind==='clinic' && (row.orthopedics || row.pain);
        return this.directoryScope==='pain' ? korean || western : this.practice==='korean' ? korean : western;
      });
      if (this.pointOrder==='opened') rows.sort((a,b)=>(b.openedOn || '').localeCompare(a.openedOn || '') || a.meters-b.meters);
      return rows;
    },
    get openingSummary(){
      const rows=this.nearbyRows;
      const dated=rows.filter(r=>r.openedOn);
      const recent=dated.filter(r=>r.openedOn>openingStart && r.openedOn<=this.dates.hira);
      return '표시 기관 중 최근 2년 등록 개설 '+recent.length+'곳 · 개설일 미상 '+(rows.length-dated.length)+'곳. 심평원 '+this.dates.hira+' 기준 운영 목록이며 이전·폐업 이력과 첫 진료일은 별도 확인이 필요합니다.';
    },
    get visibleCategories(){return [...new Set(this.nearbyRows.map(category))];},
    get activePoint(){return this.nearbyRows[this.pointIndex];},
    get activeHousingSummary(){
      const place=this.activePoint, housing=this.selectedHousing;
      return place && housing && housing.name===place.name && housing.radiusM===this.radius &&
        housing.center.every((value,i)=>value===place.coordinate?.[i]) ? housing.summary : '';
    },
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
    number(n){return Number.isFinite(n)?num.format(n):'—';},
    unit(n,u){return Number.isFinite(n)?num.format(n)+u:'자료 없음';},
    distance(n){return Number.isFinite(n)?num.format(n)+'m':'';},
    prose(value){return Array.isArray(value)?value.join(' '):value || '';},
    pointClass:category,
    pointLabel(row){return row?.typeLabel && ['hospital','koreanHospital','clinic'].includes(category(row))?row.typeLabel:pointNames[category(row)] || '';},
    openedLabel(row){return '개설일 '+(row?.openedOn || '미상');},
    persist(){
      const u=new URL(location.href);
      u.searchParams.set('site',this.siteId);u.searchParams.set('practice',this.practice);u.searchParams.set('radius',String(this.radius));
      if(this.basis==='station')u.searchParams.set('basis','station');else u.searchParams.delete('basis');
      history.replaceState(history.state,'',u);
    },
    draw(){renderDistribution(this.$refs.distributionMap,this.site,this.nearbyRows,this.radius,this.pointIndex);},
    changed(){this.pointIndex=-1;this.listLimit=listBatch;this.persist();this.draw();},
    pick(id){const next=byId.get(id);if(!next)return;if(this.city && !next.area.includes(this.city))this.city='';this.scoreId=id;if(this.siteId===id)return;this.siteId=id;this.changed();},
    readSite(id,fromDiagram=false){
      this.pick(id);
      if(fromDiagram){
        this.rankingOpen=false;
        const url=new URL(location.href);
        url.searchParams.set('site',id);
        url.hash='analysis';
        history.replaceState(history.state,'',url);
        this.updateSection();
      }
      this.$nextTick(()=>{
        const heading=document.getElementById('site-name');
        heading.setAttribute('tabindex','-1');
        heading.focus({preventScroll:true});
        if(fromDiagram){
          const list=document.querySelector('#analysis .station-list');
          const row=list.querySelector('[aria-pressed="true"]');
          if(row){
            const selected=row.getBoundingClientRect(), frame=list.getBoundingClientRect();
            if(selected.left<frame.left || selected.right>frame.right) list.scrollLeft+=selected.left-frame.left-(frame.width-selected.width)/2;
            if(selected.top<frame.top || selected.bottom>frame.bottom) list.scrollTop+=selected.top-frame.top-(frame.height-selected.height)/2;
          }
        }
        document.getElementById(fromDiagram?'analysis':'site-reader').scrollIntoView({block:'start'});
      });
    },
    setPractice(p){if(practices.includes(p) && p!==this.practice){this.practice=p;this.changed();}},
    setBasis(basis){
      if(!['station','integrated'].includes(basis) || this.basis===basis)return;
      this.basis=basis;
      this.scoreId=this.siteId;
      this.persist();
    },
    setRadius(r){
      if ((r!==500 && r!==1000) || r===this.radius) return;
      const selected=this.activePoint;
      this.radius=r;
      this.pointIndex=selected ? this.nearbyRows.indexOf(selected) : -1;
      this.listLimit=Math.max(listBatch,this.pointIndex+1);
      this.persist();this.draw();
    },
    setScope(value){this.directoryScope=value;this.changed();},
    setOrder(value){this.pointOrder=value;this.changed();},
    moreInstitutions(){this.listLimit+=listBatch;},
    applyCity(){if(!this.visibleSites.some(s=>s.id===this.siteId) && this.visibleSites.length)this.pick(this.visibleSites[0].id);},
    selectPoint(i){if(!Number.isInteger(i) || i<0 || i>=this.nearbyRows.length)return;this.pointIndex=this.pointIndex===i?-1:i;if(this.pointIndex>=this.listLimit)this.listLimit=this.pointIndex+1;this.draw();},
  };
});
Alpine.start();

import Alpine from 'alpinejs';
import {clinicReportAsOf, clinicReportYear} from '../clinic-report-period.js';
import '../facility-footfall.js';
import guideData from '../opening-guide-data.json';
import {siteClinicDirectory} from '../clinic-lifecycle.js';
import catchments from './candidate-catchments.json';
import trafficData from './station-traffic.json';
import staffingData from './staffing-rings.json';
import {stationTrafficFor, trafficVolume, trafficCoverage} from './station-ridership.js';
import {housingText, housingCoverage} from './candidate-housing.js';
import {defaultRadius, guideRadii, radiusLabel as formatRadius} from './radii.js';
import {siteAdvice, fieldPlaybook, fieldSources, sourceCaption} from '../opening-guide-analysis.js';
import '../opening-guide-rent.js';
import {rankOpeningSites, rankingMethod, reportedRevenue, painFieldChecks, rankLabel, scoreLabel, partLabel} from './ranking.js';
import {decisionPanel} from './decision-panel.js';
import {buildSiteDecision} from './site-decision.js';
import './decision-panel.css';
import './linked-map.js';
import {clinicCoverage, clinicDateLabel, clinicSupplementLabel, isRecentClinicOpening, renderClinicContact} from '../clinic-marker-label.js';
import './distribution-plot.js';
import {visitRooms} from './visit-rooms.js';
import {firstShopStop} from './first-shop-stop.js';
import './field-walk.js';
import './apartment-list.js';
import {companionBrief} from './companion-tour.js';
import './visit-survey.css';
import './style.css';
import './distribution-plot.css';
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
  ...siteClinicDirectory(site,sourceDates.hira,Math.max(...guideRadii)),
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

const siteReports = new Map();
function otherRadiusRanks(siteId, practice, radius, basis) {
  return guideRadii.filter(value => value !== radius).map(value =>
    rankTable(practice,value,basis).find(row=>row.siteId===siteId));
}

function getSiteReport(siteId, practice, radius, basis) {
  const key = [siteId,practice,radius,basis].join('/');
  if (!siteReports.has(key)) {
    const rank = rankTable(practice,radius,basis).find(row=>row.siteId===siteId);
    siteReports.set(key, buildSiteDecision({
      site:byId.get(siteId), practice, radius, rank, otherRanks:otherRadiusRanks(siteId,practice,radius,basis),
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
  const requestedRadius=Number(params.get('radius'));
  const initialRadius=guideRadii.includes(requestedRadius)?requestedRadius:defaultRadius;
  const initialBasis=params.get('basis')==='station'?'station':'integrated';
  const initialRanking = rankTable(initialPractice,initialRadius,initialBasis);
  const initialSite = byId.get(params.get('site')) || byId.get(initialRanking[0].siteId);
  const trafficSources = trafficData.sources.map(source=>({...source,period:trafficData.period}));
  const sourceRows = [...guideData.sources, ...catchments.sources, ...trafficSources, ...fieldSources];
  const openingCutoff = new Date(sourceDates.hira+'T00:00:00Z');
  openingCutoff.setUTCFullYear(openingCutoff.getUTCFullYear()-2);
  const openingStart = openingCutoff.toISOString().slice(0,10);
  return {
    sites:candidates, allSites:candidates, routeStops:stops, railRoutes:routes, guideRadii, formatRadius,
    playbook:fieldPlaybook, dates:sourceDates, sourceCaption, rankingMethod, reportedRevenue, painFieldChecks, categoryLabels:pointNames,
    allSources:sourceRows.filter((s,i)=>s?.label && /^https?:\/\//.test(s.url || '') && sourceRows.findIndex(p=>p.url===s.url && p.label===s.label)===i),
    city:'', siteId:initialSite.id, practice:initialPractice, basis:initialBasis, scoreId:initialSite.id, rankExpanded:false, rankingOpen:false,
    radius:initialRadius, pointIndex:-1, section:'ranking', directoryScope:'pain', statusFilter:'all', pointOrder:'distance', listLimit:listBatch,
    init(){
      this.updateSection();
      const facility=params.get('facility');
      if(facility){
        this.pointIndex=this.nearbyRows.findIndex(row=>row.id===facility);
        this.listLimit=Math.max(listBatch,this.pointIndex+1);
      }
      this.$nextTick(()=>this.draw());
    },
    reopenSectionLink(event){
      const href=event.target.closest?.('a[href^="#"]')?.getAttribute('href');
      if(!event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && href===location.hash)this.updateSection();
    },
    updateSection(){
      const target=location.hash.slice(1);
      const destination=document.getElementById(target);
      const disclosure=destination?.closest('details.guide-disclosure');
      if(disclosure){
        disclosure.open=true;
        this.$nextTick(()=>destination.scrollIntoView({block:'start'}));
      }
      const scoreTarget=['rank-scorecard','score-practice','score-clinic-changes'].includes(target);
      this.section=scoreTarget ? 'ranking' : target;
      if(this.section==='ranking'){
        this.rankingOpen=true;
        if(target==='score-clinic-changes')destination.querySelector('details').open=true;
        if(scoreTarget) this.$nextTick(()=>document.getElementById(target)?.scrollIntoView({block:'start'}));
      }else if(target==='lease-break-even'){
        this.$nextTick(()=>document.getElementById(target)?.openCalculator());
      }else if(target==='nearby-institutions'){
        this.directoryScope=new URLSearchParams(location.search).get('scope')==='korean'?'korean':'all';
      }else if(!target){
        this.rankingOpen=false;
      }
    },
    get ranks(){return rankTable(this.practice,this.radius,this.basis);},
    get basisLabel(){return this.basis==='station'?'역세권 비교':'전체 후보 통합';},
    get firstVisits(){return this.ranks.filter(row=>row.rank!=null && row.rank <= 3);},
    get companionBrief(){
      const row=this.ranks.find(r=>r.siteId===this.siteId);
      const others=otherRadiusRanks(this.siteId,this.practice,this.radius,this.basis);
      return companionBrief(this.site,this.radius,this.practice,row,others,this.ranks.filter(r=>r.rank!=null).length);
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
    usageGuide(topic,from,site=this.siteId) {
      return helpLink(topic,{site,practice:this.practice,radius:this.radius,basis:this.basis},from);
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
    checkHref(siteId,target,scope){
      const url=new URL(location.href);
      url.searchParams.set('site',siteId);
      url.searchParams.set('radius',this.radius);
      url.searchParams.set('practice',this.practice);
      if(scope==='korean')url.searchParams.set('scope',scope);else url.searchParams.delete('scope');
      if(this.basis==='station')url.searchParams.set('basis','station');else url.searchParams.delete('basis');
      url.hash=target;
      return url.href;
    },
    openCheck(event,id,target,scope){
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
      event.preventDefault();
      this.pick(id);
      if(target==='nearby-institutions'){
        this.statusFilter='all'; this.directoryScope=scope==='korean'?'korean':'all';
        this.pointIndex=-1; this.listLimit=listBatch;
        this.$nextTick(()=>this.draw());
      }
      history.replaceState(history.state,'',this.checkHref(id,target,scope));
      this.updateSection();
      this.$nextTick(()=>{
        const element=document.getElementById(target);
        if(target!=='lease-break-even')element.focus({preventScroll:true});
        element.scrollIntoView({block:'start'});
      });
    },
    get radiusComparison(){
      return otherRadiusRanks(this.scoreCard.siteId,this.practice,this.radius,this.basis)
        .map(row => formatRadius(row.radius)+' '+rankLabel(row)+(row.score==null?'':' ('+scoreLabel(row)+'점)')).join(' · ');
    },
    get supplyComparison(){
      const site=byId.get(this.scoreCard.siteId);
      const field=this.practice==='korean'?'korean':'musculoskeletal';
      const label=this.practice==='korean'?'한의원':'정형·통증 신고 의원';
      return label+'은 '+guideRadii.map(radius => formatRadius(radius)+' 안 '+this.unit(site.rings[radius]?.[field],'곳')).join(', ')+'입니다.';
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
    catalogLines, catalogLineColors, compactOpeningMonth, isRecentClinicOpening, clinicSupplementLabel, renderClinicContact,
    clinicReportAsOf, clinicReportYear,
    catalogRank(id){return this.rankLabel(this.ranks.find(row=>row.siteId===id));},
    get ring(){return this.site.rings?.[this.radius] || {};},
    get housing(){return this.site.housing?.[this.radius];},
    housingText, housingCoverage, trafficVolume, trafficCoverage,
    get radiusLabel(){return formatRadius(this.radius);},
    get scopeLabel(){return this.directoryScope==='all'?'병·의원 전체':this.directoryScope==='korean'?'한의원만':this.directoryScope==='practice'?this.practiceLabel:'한의원 + 정형·통증 의원';},
    get activeDirectory(){
      return (this.site.listedFacilities || this.site.nearby).filter(row=>{
        if (!Number.isFinite(row.meters) || (row.exactMeters ?? row.meters)>this.radius) return false;
        if (this.directoryScope==='all') return true;
        const korean = row.kind==='koreanClinic';
        if (this.directoryScope==='korean') return korean;
        const western = row.kind==='clinic' && (row.orthopedics || row.pain);
        return this.directoryScope==='pain' ? korean || western : this.practice==='korean' ? korean : western;
      });
    },
    get recentOpenings(){return this.activeDirectory.filter(isRecentClinicOpening);},
    get radiusClosures(){return (this.site.closedFacilities || []).filter(row=>Number.isFinite(row.meters) && (row.exactMeters ?? row.meters)<=this.radius);},
    get nearbyRows(){
      const includeKorean=this.directoryScope!=='practice' || this.practice==='korean';
      const rows=this.statusFilter==='closed' ? [...this.radiusClosures] :
        this.statusFilter==='new' ? [...this.recentOpenings] :
        [...this.activeDirectory,...(includeKorean?this.radiusClosures:[])];
      return rows.sort((a,b)=>{
        if (this.pointOrder==='opened') {
          const byDate=(b.closedOn || b.openedOn || '').localeCompare(a.closedOn || a.openedOn || '');
          if (byDate) return byDate;
        }
        return a.meters-b.meters || a.name.localeCompare(b.name,'ko');
      });
    },
    get visibleTotals(){
      const rows=this.nearbyRows, closures=rows.filter(row=>row.closedOn).length;
      return '기관 목록 '+(rows.length-closures)+'곳 · 폐업 기록 '+closures+'곳';
    },
    get directoryCoverage(){
      const rows=this.activeDirectory;
      const checked=rows.filter(row=>row.roster);
      const latest=checked.reduce((date,row)=>row.roster.checkedOn>date?row.roster.checkedOn:date,'');
      const roster='공단 또는 보건소 명부 확인 '+checked.length+'/'+rows.length+'곳'+(latest?' (최근 확인 '+latest+')':'');
      const undated=checked.filter(row=>row.rosterOnly && !row.openedOn).length;
      return [clinicCoverage(this.dates.hira,rows),roster,undated?'분기 미수록·개설일 미상 '+undated+'곳':''].filter(Boolean).join(' · ');
    },
    get openingSummary(){
      const rows=this.activeDirectory.filter(row=>!row.supplemental && !row.rosterOnly);
      const dated=rows.filter(r=>r.openedOn);
      const recent=dated.filter(r=>r.openedOn>openingStart && r.openedOn<=this.dates.hira);
      return '이 목록의 심평원 기관 중 기준일 직전 2년 개설 '+recent.length+'곳 · 개설일 미상 '+(rows.length-dated.length)+'곳. 기준일 이후 개·폐업은 일부만 확인했습니다.';
    },
    get visibleCategories(){return [...new Set(this.nearbyRows.map(category))];},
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
    number(n){return Number.isFinite(n)?num.format(n):'—';},
    unit(n,u){return Number.isFinite(n)?num.format(n)+u:'자료 없음';},
    distance(n){return Number.isFinite(n)?num.format(n)+'m':'';},
    prose(value){return Array.isArray(value)?value.join(' '):value || '';},
    pointClass:category,
    pointLabel(row){return row?.typeLabel && ['hospital','koreanHospital','clinic'].includes(category(row))?row.typeLabel:pointNames[category(row)] || '';},
    openedLabel:clinicDateLabel,
    persist(){
      const u=new URL(location.href);
      u.searchParams.set('site',this.siteId);u.searchParams.set('practice',this.practice);u.searchParams.set('radius',String(this.radius));
      if (u.searchParams.has('facility')){
        if (this.activePoint) u.searchParams.set('facility',this.activePoint.id);
        else u.searchParams.delete('facility');
      }
      if(this.basis==='station')u.searchParams.set('basis','station');else u.searchParams.delete('basis');
      if(this.directoryScope==='korean')u.searchParams.set('scope','korean');else u.searchParams.delete('scope');
      history.replaceState(history.state,'',u);
    },
    draw(){this.$refs.distributionMap?.setData(this.site,this.nearbyRows,this.radius,this.pointIndex,category);},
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
      if (!guideRadii.includes(r) || r===this.radius) return;
      const selected=this.activePoint;
      this.radius=r;
      this.pointIndex=selected ? this.nearbyRows.indexOf(selected) : -1;
      this.listLimit=Math.max(listBatch,this.pointIndex+1);
      this.persist();this.draw();
    },
    setScope(value){this.directoryScope=value;this.changed();},
    setOrder(value){this.pointOrder=value;this.changed();},
    setStatusFilter(value){this.statusFilter=value;this.changed();},
    moreInstitutions(){this.listLimit+=listBatch;},
    applyCity(){if(!this.visibleSites.some(s=>s.id===this.siteId) && this.visibleSites.length)this.pick(this.visibleSites[0].id);},
    selectPoint(i){if(!Number.isInteger(i) || i<0 || i>=this.nearbyRows.length)return;this.pointIndex=this.pointIndex===i?-1:i;if(this.pointIndex>=this.listLimit)this.listLimit=this.pointIndex+1;if(params.has('facility'))this.persist();this.draw();},
  };
});
Alpine.start();

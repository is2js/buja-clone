import {distanceMeters} from '../walking.js';
import {validCoordinate} from '../clinic-notebook.js';
import {defaultRadius,guideRadii,radiusLabel} from '../opening-guide/radii.js';
import {fitOpeningMap,openingMapRadius} from '../opening-guide/linked-map-view.js';
import {RentalPins} from './rental-pins.js';
import {amount} from './rental-comparison.js';
import './field-map.css';

let directory;
function loadDirectory() {
  directory ??= Promise.all([
    import('../opening-guide-data.json'), import('../clinic-lifecycle.js'),
  ]).then(([{default:data},{siteClinicDirectory}])=>{
    const sites=[...data.sites,...data.comparisonSites];
    const date=data.sources.find(source=>source.id==='hira').asOf;
    const cache=new Map();
    return {sites,lookup(id) {
      const site=sites.find(site=>site.id===id);
      if(!site)return null;
      if(!cache.has(id)) {
        const {listedFacilities,closedFacilities}=siteClinicDirectory(site,date,Math.max(...guideRadii));
        cache.set(id,{site,rows:[...listedFacilities.filter(isFieldClinic),...closedFacilities.filter(row=>row.kind==='koreanClinic')]});
      }
      return cache.get(id);
    }};
  }).catch(error=>{directory=null;throw error;});
  return directory;
}
function isFieldClinic(row) {
  return row.kind==='koreanClinic' || row.kind==='clinic' && (row.orthopedics || row.pain);
}
function directions(start,place) {
  const point=row=>encodeURIComponent(row.name)+','+row.coordinate[1]+','+row.coordinate[0];
  return 'https://map.kakao.com/link/by/walk/'+point(start)+'/'+point(place);
}
function link(text,url) {
  const a=document.createElement('a');a.textContent=text;a.href=url;return a;
}

class PriorityFieldMap extends HTMLElement {
  connectedCallback() {
    this.innerHTML=`
      <div class="priority-map-controls"><label>지도 반경 <select data-radius></select></label><span data-count aria-live="polite"></span></div>
      <p class="priority-map-hint" data-hint></p>
      <div data-map-slot></div>
      <p data-map-status role="status"></p><button type="button" data-retry hidden>지도 다시 열기</button>
      <nav class="priority-map-links" aria-label="선택 지역 임장 자료" data-map-links></nav>`;
    this.abort=new AbortController();
    const listen=(type,fn)=>this.addEventListener(type,fn,{signal:this.abort.signal});
    listen('change',event=>{
      if(!event.target.matches('[data-radius]'))return;
      this.radius=Number(event.target.value);this.index=-1;this.renderRows();
    });
    listen('click',event=>{if(event.target.closest('[data-retry]'))this.load();});
    listen('guide-place',event=>{
      const index=event.detail?.index;
      if(!Number.isInteger(index)||!this.rows?.[index])return;
      this.index=this.index===index?-1:index;
      this.map.setSelection(this.context.site,this.rows,this.radius,this.index);
      this.refreshLinks();
    });
    listen('guide-open-offices',()=>{
      if(this.full)location.assign(this.guideLink('site-premises'));
    });
    this.observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return;
      this.visible=true;this.observer.disconnect();this.load();
    },{rootMargin:'320px'});
    this.observer.observe(this);
  }
  disconnectedCallback() {
    this.abort?.abort();this.observer?.disconnect();this.ticket=null;this.visible=false;this.map=null;this.covered=null;
  }
  setSite(candidate,offers=[]) {
    if(!candidate || this.candidate===candidate)return;
    if(this.candidate && (this.candidate.id || this.candidate)===(candidate.id || candidate))return;
    this.candidate=candidate;this.offers=offers;this.radius=defaultRadius;this.index=-1;
    this.pendingRental=null;this.rentalPopup?.remove();this.rentalPopup=null;
    if(this.visible)this.load();
  }
  async load() {
    if(!this.candidate || !this.isConnected)return;
    const ticket=Symbol();this.ticket=ticket;
    const choice=this.candidate, guideId=typeof choice==='string'?choice:choice.guideId;
    const slot=this.querySelector('[data-map-slot]'), status=this.querySelector('[data-map-status]');
    this.context=null;slot.hidden=true;this.querySelector('[data-count]').textContent='';
    this.querySelector('[data-map-links]').replaceChildren();this.querySelector('[data-retry]').hidden=true;
    status.textContent='선택한 지역의 지도를 여는 중입니다.';
    try {
      const [,guide]=await Promise.all([import('../opening-guide/linked-map.js'), guideId?loadDirectory():null]);
      if(ticket!==this.ticket)return;
      const extended=guide?.lookup(guideId);
      if(!extended && (!validCoordinate(choice.coordinate) || !Array.isArray(choice.nearby)))throw Error('위치 자료 없음');
      this.full=Boolean(extended);
      this.context=extended || {site:choice,rows:choice.nearby.filter(isFieldClinic).map(row=>({
        ...row,exactMeters:distanceMeters(choice.coordinate,row.coordinate),
      }))};
      this.dataset.coverage=this.full?'guide':'medical';
      this.querySelector('[data-hint]').textContent=this.full
        ?(this.offers.length?'붉은 임대 표식을 누르면 광고 금액과 담당 중개사가 나옵니다. 같은 위치의 광고는 묶어서 표시합니다. ':'')+'번호만 붙은 건물은 현장 답사 후보입니다.'
        :'이 지역은 철도역과 조사 반경 안의 의료기관 위치를 수록했습니다. 상가·중개사·폐업 자료는 현장 확인이 필요합니다.';
      const radii=this.full?guideRadii:guideRadii.filter(r=>r<=1000);
      const picker=this.querySelector('[data-radius]');
      picker.replaceChildren(...radii.map(r=>new Option(radiusLabel(r),String(r))));
      picker.value=String(this.radius);
      // The same map instance preserves the user's choice of 2D/3D when a candidate changes.
      if(!this.map) {
        this.map=document.createElement('opening-linked-map');this.map.id='survey-map';
        this.map.rentalPins=new RentalPins(rows=>this.showRentalPopup(rows));
        slot.replaceChildren(this.map);
      }
      if(this.covered!==this.full) {
        this.map.survey.showShops=this.full;this.map.brokers.enabled=this.full;this.map.uses.enabled=this.full;
        this.covered=this.full;
      }
      this.map.stationCandidates=guide?.sites || [choice];
      slot.hidden=false;this.renderRows();status.textContent='';
      if(this.pendingRental)this.focusRental(this.pendingRental);
    } catch {
      if(ticket!==this.ticket)return;
      status.textContent='이 지역의 임장 지도 자료를 불러올 수 없습니다.';
      this.querySelector('[data-retry]').hidden=false;
    }
  }
  renderRows() {
    if(!this.context || !this.map)return;
    const {site,rows}=this.context;
    this.rows=rows.filter(row=>Number.isFinite(row.exactMeters) && row.exactMeters<=this.radius)
      .sort((a,b)=>a.exactMeters-b.exactMeters || a.name.localeCompare(b.name,'ko'));
    const korean=this.rows.filter(row=>row.kind==='koreanClinic' && !row.closedOn).length;
    const pain=this.rows.filter(row=>row.kind==='clinic').length;
    const closed=this.rows.filter(row=>row.closedOn).length;
    this.map.rentalPins.set(this.offers.filter(row=>row.distance!==null && row.distance<=this.radius));
    this.rentalPopup?.remove();this.rentalPopup=null;
    this.querySelector('[data-count]').textContent=site.name+' · 한의원 '+korean+'곳 · 정형·통증 신고 의원 '+pain+'곳'+(this.full?' · 한의원 폐업 기록 '+closed+'곳':'');
    this.map.setSelection(site,this.rows,this.radius,this.index);
    this.refreshLinks();
  }
  focusRental(row) {
    if(!row.current || row.distance===null || row.siteId!==this.candidate?.id)return;
    this.pendingRental=row;
    if(!this.context || !this.map) {
      this.scrollIntoView({block:'start'});
      if(!this.visible){this.visible=true;this.observer?.disconnect();this.load();}
      return;
    }
    this.pendingRental=null;
    const radius=guideRadii.find(r=>r>=row.distance);
    if(radius && row.distance>this.radius) {
      this.radius=radius;this.querySelector('[data-radius]').value=String(radius);this.renderRows();
    }
    this.map.frame.scrollIntoView({block:'center'});
    const view=fitOpeningMap(openingMapRadius(row.coordinate,240),this.map.dimensions());
    if(view) {
      this.map.nav.mapView=view;
      if(this.map.mode3d.active)this.map.mode3d.syncCamera();else this.map.draw();
    }
    this.showRentalPopup([row]);
  }
  showRentalPopup(rows) {
    this.rentalPopup?.remove();
    const panel=document.createElement('section');panel.className='rental-popup';
    panel.setAttribute('aria-label','선택한 임대 광고');
    const close=document.createElement('button');close.type='button';close.textContent='닫기';
    close.onclick=()=>panel.remove();panel.append(close);
    for(const row of rows) {
      const title=document.createElement('strong');title.textContent=row.headline;
      const cost=document.createElement('p');cost.textContent='보증금 '+amount(row.deposit)+' · 월세 '+amount(row.rent)+' · 관리비 '+amount(row.fee);
      const nav=document.createElement('nav');
      if(row.phone)nav.append(link((row.broker || '담당 중개사')+' '+row.phone,'tel:'+row.phone.replace(/[^\d+]/g,'')));
      const source=link('매물 원문 ↗',row.url);source.target='_blank';source.rel='noopener';nav.append(source);
      const card=link('조건 전체','#offer-'+row.id);card.onclick=()=>panel.remove();nav.append(card);
      panel.append(title,cost,nav);
    }
    this.map.frame.append(panel);this.rentalPopup=panel;close.focus({preventScroll:true});
    panel.onkeydown=event=>{if(event.key==='Escape'){event.stopPropagation();panel.remove();this.map.surface.focus({preventScroll:true});}};
  }
  guideLink(hash) {
    const query=new URLSearchParams({site:this.context.site.id,radius:this.radius,practice:'korean'});
    if(this.rows[this.index])query.set('facility',this.rows[this.index].id);
    return '../opening-guide/?'+query+'#'+hash;
  }
  refreshLinks() {
    const nav=this.querySelector('[data-map-links]'), selected=this.rows[this.index];
    nav.replaceChildren();
    if(selected && validCoordinate(selected.coordinate)) {
      const route=link(this.context.site.name+' → '+selected.name+' 도보 길찾기 ↗',directions(this.context.site,selected));
      route.target='_blank';route.rel='noopener';nav.append(route);
    }
    if(this.full)nav.append(link('상가·중개사 연락처',this.guideLink('site-premises')),link('기존 임장 가이드에서 보기',this.guideLink('field-map')));
    else {
      const source=link('심평원 의료기관 원자료 ↗','https://www.data.go.kr/data/15051059/fileData.do');
      source.target='_blank';source.rel='noopener';nav.append(source);
    }
  }
}
customElements.define('priority-field-map',PriorityFieldMap);

import {getApartmentCatchment,loadApartmentCatchmentData} from '../apartment-catchment.js';
import {isFieldFacility,validCoordinate} from '../clinic-notebook.js';
import {facilityCatchmentSummary} from '../clinic-catchment.js';
import {sameHousingSnapshot} from './candidate-housing.js';
import {guideRadii,radiusLabel} from './radii.js';
import './apartment-list.css';

const number=new Intl.NumberFormat('ko-KR');

export function renderApartmentRows(list,complexes) {
  const rows=complexes.map(apartment=>{
    const item=document.createElement('li');
    const name=document.createElement('strong');
    name.textContent=apartment.name;
    const size=document.createElement('span');
    size.textContent=apartment.households==null?'세대수 미확인':number.format(apartment.households)+'세대';
    const distance=document.createElement('small');
    distance.textContent='직선 '+number.format(apartment.distanceM)+'m';
    item.append(name,size,distance);
    return item;
  });
  list.replaceChildren(...rows);
  list.scrollTop=0;
}

class OpeningApartmentList extends HTMLElement {
  connectedCallback(){
    if(this.status){
      this.observer?.observe(this);
      return;
    }
    this.hidden=true;
    this.innerHTML=`<p class="apartment-list-status" role="status"></p>
      <ul class="guide-apartment-rows" tabindex="0" hidden></ul>
      <p class="apartment-list-source" hidden></p>
      <button type="button" hidden>단지 목록 다시 불러오기</button>`;
    this.status=this.querySelector('[role="status"]');
    this.list=this.querySelector('ul');
    this.note=this.querySelector('.apartment-list-source');
    this.retry=this.querySelector('button');
    this.retry.addEventListener('click',()=>this.load(this.selection));
    if(this.hasAttribute('compact') && typeof IntersectionObserver!=='undefined'){
      this.observer=new IntersectionObserver(entries=>{
        if(!entries.some(entry=>entry.isIntersecting))return;
        this.observer.disconnect();
        this.observer=null;
        if(this.selection)this.load(this.selection);
      },{rootMargin:'250px'});
      this.observer.observe(this);
    }
  }

  disconnectedCallback(){
    this.observer?.disconnect();
  }

  setPlace(place,radius){
    const candidate=place?.anchorType==='station' || place?.anchorType==='bus';
    const eligible=candidate || (isFieldFacility(place) && place.kind!=='pharmacy');
    const key=eligible && validCoordinate(place?.coordinate) && guideRadii.includes(radius)
      ? JSON.stringify([candidate,place.id,place.name,place.coordinate,radius]) : '';
    if(key===this.selection?.key || (!key && !this.selection))return;
    this.selection=key?{key,name:place.name,center:[...place.coordinate],radius,
      candidate,snapshot:candidate?place.housing?.[radius]:null}:null;
    this.hidden=!key;
    this.list.replaceChildren();
    this.list.hidden=this.note.hidden=this.retry.hidden=true;
    this.status.textContent=key?'배후 아파트 목록을 불러오는 중입니다.':'';
    if(this.selection && !this.observer)this.load(this.selection);
  }

  async load(selection){
    if(!selection)return;
    this.retry.hidden=true;
    this.status.textContent='배후 아파트 목록을 불러오는 중입니다.';
    let dataset;
    try{dataset=await loadApartmentCatchmentData();}
    catch{
      if(this.selection!==selection)return;
      this.status.textContent='배후 아파트 목록을 불러오지 못했습니다.';
      this.retry.hidden=false;
      return;
    }
    if(this.selection!==selection)return;
    const {candidate,name,center,radius,snapshot}=selection;
    const result=getApartmentCatchment(dataset,center,radius);
    if(candidate && !sameHousingSnapshot(snapshot,result)){
      this.status.textContent='후보지 집계와 단지 자료의 기준이 달라 이름 목록을 표시할 수 없습니다. 자료 갱신이 필요합니다.';
      return;
    }
    const area=radiusLabel(radius);
    const summary=facilityCatchmentSummary({name,center,radiusM:radius,result});
    const hasRows=result.complexes.length>0;
    this.status.textContent=this.hasAttribute('compact') && hasRows?'단지 목록 · 가까운 순':summary;
    if(!hasRows)return;
    this.list.setAttribute('aria-label',name+' 중심 직선 '+area+' 배후 아파트 목록, 가까운 순');
    this.list.hidden=false;
    renderApartmentRows(this.list,result.complexes);
    if(!this.hasAttribute('compact')){
      this.note.textContent=['단지 위치 기준점까지의 직선거리',result.source,result.asOf && result.asOf+' 기준'].filter(Boolean).join(' · ');
      this.note.hidden=!this.note.textContent;
    }
  }
}

customElements.define('opening-apartment-list',OpeningApartmentList);

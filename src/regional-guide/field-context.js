import {nearbyFirstKind,firstKindInArea,regionalCatchment,propertySources} from './property.js';
import {referralContext,medicalSource} from './context.js';
import {renderApartmentRows} from '../opening-guide/apartment-list.js';
import {facilityCatchmentSummary} from '../clinic-catchment.js';
import walkData from './walks.json';
import './provider-context.js';
import './institution-cards.js';
import './visit-notebook.js';
import './street-review.js';
import {firstVisitEvidence} from './street-model.js';
import './field-context.css';

export function providerLayers(region,anchor,provider,radius){
  if(!provider || provider.closedOn)return {catchment:null,walk:null};
  const record=walkData.sites[anchor.id];
  const matches=record && record.coordinate.every((v,i)=>v===anchor.coordinate[i]);
  return {catchment:regionalCatchment(region,provider.coordinate,radius),
    walk:matches ? record.facilities[provider.coordinate?.join(',')]?.path : null};
}
const buildingCache=new Map();
const rankedBuildingCache=new Map();
export function visitBuildings(region,anchor,radius,practice,rows,areaCode){
  const key=[region,anchor.id,anchor.coordinate.join(','),radius,practice,areaCode].join('/');
  if(!rankedBuildingCache.has(key)){
    const review=firstVisitEvidence(region,anchor,radius,practice,rows,areaCode);
    const ranks=new Map(review.buildings.map(r=>[r.id,r.rank]));
    rankedBuildingCache.set(key,rows.map(r=>ranks.has(r.id)?{...r,recommendation:{rank:ranks.get(r.id),label:'첫 답사'}}:r));
  }
  return rankedBuildingCache.get(key);
}
export function buildingsFor(region,anchor,radius,areaCode){
  const key=[region,anchor.id,anchor.coordinate.join(','),areaCode || radius].join('/');
  if(!buildingCache.has(key))buildingCache.set(key,areaCode ? firstKindInArea(region,areaCode,anchor.coordinate) : nearbyFirstKind(region,anchor.coordinate,radius));
  return buildingCache.get(key);
}
function node(tag,text){const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;}
const number=new Intl.NumberFormat('ko-KR');
class RegionalPremises extends HTMLElement {
  connectedCallback(){
    if(this.firstElementChild)return;
    this.innerHTML='<details class="rg-details"><summary>상가 용도 · 먼저 확인할 건물</summary><p data-count></p><p class="fine">건축물대장의 주용도와 주소가 연결된 건물입니다. 가까운 제1종 건물부터 중개사에게 공실·층호를 문의하세요. 복합 용도는 해당 호실의 대장을 따로 확인하세요.</p>'+
      '<label>표시 용도 <select><option value="all">제1종·복합</option><option value="first">제1종 주용도</option><option value="mixed">복합 기재</option></select></label><ol class="rg-scroll"></ol><button type="button" data-more>주소 더 보기</button><p data-source></p></details>';
    this.querySelector('select').onchange=()=>{this.limit=12;this.draw();};
    this.querySelector('[data-more]').onclick=()=>{this.limit+=20;this.draw();};
  }
  setData(region,label,rows){
    if(this.label===label && this.rows===rows)return;
    this.region=region;this.label=label;this.rows=rows;this.limit=12;this.draw();
  }
  draw(){
    const mode=this.querySelector('select').value;
    const picked=this.rows.filter(b=>mode==='all' || b.status===mode);
    const first=this.rows.filter(b=>b.status==='first').length;
    this.querySelector('[data-count]').textContent=this.label+' · 제1종 주용도 '+number.format(first)+'곳 · 복합 기재 '+number.format(this.rows.length-first)+'곳';
    const list=this.querySelector('ol');
    list.replaceChildren(...picked.slice(0,this.limit).map(b=>{
      const li=node('li'), head=node('b',b.name || b.address), badge=node('small',b.status==='first'?'제1종 주용도':'복합 기재');
      badge.className='rg-use '+b.status;
      li.append(badge,head,node('span',[b.name && b.name!==b.address && b.address,Number.isFinite(b.meters)?'기준점 직선 '+number.format(b.meters)+'m':''].filter(Boolean).join(' · ')));
      const button=node('button','호실 수첩에 담기');button.type='button';
      button.onclick=()=>document.querySelector('regional-visit-book')?.startAddress(b);li.append(button);return li;
    }));
    if(!picked.length)list.append(node('li','이 범위와 조건에서 공식 주소·좌표가 일치한 건물이 없습니다.'));
    this.querySelector('[data-more]').hidden=picked.length<=this.limit;
    const source=this.querySelector('[data-source]');source.replaceChildren();
    for(const s of propertySources(this.region).filter(s=>/건축물|상권/.test(s.label))){
      const a=node('a',s.label+' · '+s.asOf+' ↗');a.href=s.url;source.append(a,' ');
    }
  }
}
customElements.define('regional-premises',RegionalPremises);

class RegionalNeighborhood extends HTMLElement {
  connectedCallback(){
    if(this.firstElementChild)return;
    this.innerHTML='<details class="rg-details"><summary data-title></summary><div data-apts><p></p><ul class="guide-apartment-rows" tabindex="0"></ul></div>'+
      '<p data-stats></p><ul class="rg-scroll" data-list></ul><small data-ref></small></details>';
  }
  setData(region,anchor,radius,withHousing){
    const sig=[region,anchor.id,anchor.coordinate.join(','),radius,withHousing].join('/');
    if(sig===this.sig)return;this.sig=sig;
    const centerLabel=anchor.name+(anchor.boundary?' 경계 대표점':'');
    const label=centerLabel+' 기준 직선 '+number.format(radius)+'m';
    this.querySelector('[data-title]').textContent=withHousing?'주변 약국·병원과 기준점 배후 아파트':'주변 약국·한방병원·병원급';
    const apts=this.querySelector('[data-apts]');apts.hidden=!withHousing;
    if(withHousing){
      const result=regionalCatchment(region,anchor.coordinate,radius);
      apts.querySelector('p').textContent=facilityCatchmentSummary({name:centerLabel,center:anchor.coordinate,radiusM:radius,result});
      renderApartmentRows(apts.querySelector('ul'),result.complexes);
    }
    const rows=referralContext(region,anchor.coordinate,radius);
    const pharmacies=rows.filter(r=>r.kind==='약국').length, korean=rows.filter(r=>r.kind==='한방병원').length;
    this.querySelector('[data-stats]').textContent=label+' · 약국 '+pharmacies+'곳 · 한방병원 '+korean+'곳 · 의과 병원급 '+(rows.length-pharmacies-korean)+'곳';
    this.querySelector('[data-list]').replaceChildren(...rows.map(r=>{const li=node('li');li.append(node('b',r.name),node('span',r.kind+' · '+number.format(Math.round(r.meters))+'m · '+r.address));return li;}));
    const source=this.querySelector('[data-ref]');source.replaceChildren('해당 시·군 명부에서 좌표가 확인된 기관 · ');
    const a=node('a',medicalSource.label+' '+medicalSource.asOf+' ↗');a.href=medicalSource.url;source.append(a);
  }
}
customElements.define('regional-neighborhood',RegionalNeighborhood);

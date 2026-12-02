import {medicalDetails,medicalSource} from './context.js';
import {regionalBuildingUse,regionalCatchment,regionalHousingCoverage,propertySources} from './property.js';
import {renderApartmentRows} from '../opening-guide/apartment-list.js';
import {facilityCatchmentSummary} from '../clinic-catchment.js';
import {radiusLabel} from '../opening-guide/radii.js';

class RegionalProviderContext extends HTMLElement {
  connectedCallback(){
    if(this.firstElementChild)return;
    this.hidden=true;
    this.innerHTML='<details class="rg-details"><summary>진료시간·주차·건축물대장 확인</summary><div data-info></div></details>'+
      '<section class="rg-housing"><h4>선택 기관 주변 배후 아파트</h4><p data-homes></p><ul class="guide-apartment-rows" tabindex="0"></ul><small data-housing-source></small></section>';
  }
  setSelection(region,row,radius){
    this.hidden=!row || Boolean(row.closedOn);
    if(this.hidden){this.signature=null;return;}
    const signature=[region,row.id,row.coordinate?.join(','),radius].join('/');
    if(this.signature===signature)return;
    this.signature=signature;
    const info=this.querySelector('[data-info]');
    info.replaceChildren();
    const add=(tag,txt,parent=info)=>{const el=document.createElement(tag);el.textContent=txt;parent.append(el);return el;};
    const {phone,hours,parking,stops}=medicalDetails(region,row.id);
    if(phone){const a=add('a','대표전화 '+phone);a.href='tel:'+phone;}
    add('p',hours?'신고 진료시간 · '+Object.entries(hours).map(([day,h])=>day.slice(0,1)+' '+h).join(' / '):'신고 진료시간 자료 없음');
    add('p',parking?'신고 주차 가능 '+parking+'대 · 환자 이용 조건은 방문 전 확인':'신고 주차 대수 자료 없음');
    if(stops?.length)add('p','신고 교통 안내 · '+stops.slice(0,4).join(' / '));
    const a=add('a','심평원 분기 자료 '+medicalSource.asOf+' ↗');a.href=medicalSource.url;
    const b=regionalBuildingUse(region,row.id);
    if(b){
      add('p','건축물대장 주용도 · '+b.mainUse+' · '+b.address);
      const a=add('a','대장 자료 '+b.asOf+' ↗');a.href=b.sourceUrl;
    }else add('p','이 기관의 주소와 정확히 연결한 건축물대장 자료가 없습니다.');
    add('p','공실·허가 여부와 해당 층·호의 용도는 중개사, 건축부서 및 보건소에 확인하세요.');
    const result=regionalCatchment(region,row.coordinate,radius);
    this.querySelector('[data-homes]').textContent=facilityCatchmentSummary({name:row.name,center:row.coordinate,radiusM:radius,result});
    const list=this.querySelector('ul');
    renderApartmentRows(list,result.complexes);
    list.hidden=!result.complexes.length;
    const ref=this.querySelector('[data-housing-source]');
    const coverage=regionalHousingCoverage(region);
    ref.textContent=[radiusLabel(radius)+' 직선 반경','시·군 명부 '+coverage.total+'개 중 위치 확인 '+coverage.matched+'개',
      coverage.point,result.asOf].filter(Boolean).join(' · ');
    for(const source of propertySources(region)){
      if(!source.url || !/아파트|공동주택|단지/.test(source.label))continue;
      ref.append(' · ');const a=add('a',source.label+' ↗',ref);a.href=source.url;
    }
  }
}
customElements.define('regional-provider-context',RegionalProviderContext);

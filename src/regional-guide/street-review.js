import {firstVisitEvidence,lifeCategories,streetDates} from './street-model.js';
import {propertySources} from './property.js';
import './street-review.css';

const number=new Intl.NumberFormat('ko-KR');
const fmt=v=>number.format(v);
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
function action(label,fn){const b=node('button',label,'rs-action');b.type='button';b.onclick=fn;return b;}

class RegionalStreetReview extends HTMLElement{
  connectedCallback(){
    if(this.heading)return;
    this.classList.add('rs-review');
    const header=node('header');
    this.heading=node('h3','첫 답사 상권과 입점 후보 건물');
    this.scope=node('span');header.append(this.heading,this.scope);
    this.picks=node('ol',null,'rs-picks');this.pickInfo=node('p',null,'rs-note');
    const blocks=node('details'),mode=node('details');
    this.blockTitle=node('summary','가까운 생활상권 격자');this.blockList=node('ol',null,'rs-blocks');
    blocks.append(this.blockTitle,this.blockList);
    mode.append(node('summary','선정 방법과 자료 범위'));
    this.method=node('div');mode.append(this.method);
    this.append(header,this.pickInfo,this.picks,blocks,mode);
  }
  setArea(region,anchor,radius,practice,premises,areaCode=null){
    this.connectedCallback();
    const result=firstVisitEvidence(region,anchor,radius,practice,premises,areaCode);
    if(this.result===result)return;
    this.result=result;this.topBuildings=result.buildings;
    const label=(practice==='western'||practice==='clinic')?'정형·통증 신고 의원':'한의원';
    this.scope.textContent=anchor.name+(areaCode?' · 구역 전체':' · 직선 '+fmt(radius)+'m');
    this.pickInfo.textContent='표제부 주용도 제1종 '+fmt(result.totalFirst)+'곳 중 방문 조건을 확인한 '+fmt(result.totalEligible)+'곳 · 서로 다른 100m 격자에서 최대 3곳';
    this.picks.replaceChildren();
    for(const b of result.buildings){
      const li=node('li'),headline=node('div',null,'rs-title');
      headline.append(node('span',b.rank+'순위'),node('strong',b.name||b.address));
      li.append(headline);
      if(b.name && b.name!==b.address)li.append(node('p',b.address));
      li.append(node('p',['표제부 주용도 제1종',b.wing && '동명 '+b.wing,b.otherUse && '기타용도 '+b.otherUse,b.floors && '지상 '+b.floors+'층'].filter(Boolean).join(' · ')));
      li.append(node('p','건물에서 직선 500m · 아파트 '+fmt(b.households)+'세대('+b.complexCount+'단지) · '+label+' '+b.direct+'곳'),
        node('p','250m 생활업소 '+fmt(b.life)+'곳 · 기준점까지 직선 '+fmt(b.meters)+'m'));
      const actions=node('div',null,'rs-actions');
      actions.append(action('지도에 표시',()=>this.showPlace(b)),action('호실 수첩에 담기',()=>document.querySelector('regional-visit-book')?.startAddress(b)));
      li.append(actions);this.picks.append(li);
    }
    if(!result.buildings.length)this.picks.append(node('li','이 범위에서는 아파트 세대·생활업소·등록 용도를 함께 확인한 방문 후보를 제시하기 어렵습니다. 아래 상권 격자나 중개사 목록에서 현장 확인을 시작하세요.','rs-empty'));
    this.blockTitle.textContent='먼저 걸어볼 100m 상권 격자 · '+result.blocks.length+'곳';
    this.blockList.replaceChildren();
    for(const b of result.blocks){
      const li=node('li');li.append(node('b',b.rank+' · '+b.address+' 일대'),
        node('p','등록 업소 '+fmt(b.total)+'곳 중 생활업소 '+fmt(b.life)+'곳 · 소매 '+fmt(b.retail)+' · 수리·개인 '+fmt(b.services)+' · 교육 '+fmt(b.education)),
        action('격자 대표점 보기',()=>this.showPlace(b)));
      this.blockList.append(li);
    }
    if(!result.blocks.length)this.blockList.append(node('li','이 범위에서는 해당 생활업종을 확인한 100m 격자가 없습니다.','rs-empty'));
    this.method.replaceChildren(node('p','첫 답사 순서는 건물 500m 내 확인 아파트 세대수 ÷ (동종 기관 수 + 1)가 큰 순서입니다. 값이 같으면 250m 생활업소 수, 기준점 거리 순으로 고릅니다. 같은 격자에서는 한 주소만 표시합니다.'),
      node('p','전용시설, 같은 유형의 기관이 분기 명부에 있는 주소, 확인 단지나 생활업소가 없는 경우는 보류합니다. 아파트 좌표 수록률이 낮거나 단독주택이 많은 곳은 순위에 들기 어렵습니다.'),
      node('p','100m 격자의 생활업종은 소진공 대분류 '+lifeCategories.join('·')+'입니다. 등록 업소 좌표를 모아 생활업소가 많은 격자를 고릅니다. 반경 가장자리는 법정구역별 격자 대표 주소가 들어온 범위입니다. '+(areaCode?'구역 비교에서는 각 격자 중 해당 법정구역 업소만 셉니다. ':'')),
      node('p','경쟁기관은 해당 시·군 분기 명부 기준입니다. 임대 매물, 실제 호실 용도, 단지 입주 인구, 유동과 매출은 현장 확인 대상입니다.'));
    const src=node('p',null,'rs-sources');
    for(const s of [...propertySources(region),{label:'심평원 명부',asOf:streetDates.medical,url:'https://www.data.go.kr/data/15051059/fileData.do'}]){
      const a=node('a',s.label+' '+s.asOf+' ↗');a.href=s.url;a.target='_blank';a.rel='noopener';src.append(a,' ');
    }
    this.method.append(src);
  }
  showPlace(place){this.dispatchEvent(new CustomEvent('regional-street-select',{bubbles:true,detail:place}));}
}
if(!customElements.get('regional-street-review'))customElements.define('regional-street-review',RegionalStreetReview);

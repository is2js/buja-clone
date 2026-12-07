import {study} from './evidence.js';
import {compareAnchors, monthlyGroups, compareMonthlyGroup} from './pattern-model.js';
import './patterns.css';

const formatter=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:1});
const display=(value,unit='')=>Number.isFinite(value)?formatter.format(value)+unit:'미확인';
function node(tag,text,className) {
  const element=document.createElement(tag);
  if(text!=null) element.textContent=text;
  if(className) element.className=className;
  return element;
}
function makeTable(caption,columns,rows) {
  const wrapper=node('div',null,'pattern-table');
  wrapper.tabIndex=0;wrapper.setAttribute('role','region');wrapper.setAttribute('aria-label',caption);
  const table=node('table');table.append(node('caption',caption));
  const header=table.createTHead().insertRow();
  for(const column of columns){const th=node('th',column);th.scope='col';header.append(th);}
  const body=table.createTBody();
  for(const [title,...cells] of rows) {
    const tr=body.insertRow(), th=node('th',title);th.scope='row';tr.append(th);
    for(const cell of cells) tr.append(node('td',cell));
  }
  wrapper.append(table);
  return wrapper;
}

const fieldCases=[
  {id:'a4a613463d06eab47e9a',type:'동천역 · 업무시설 2층',fact:'등록 주소는 분당수지 U-TOWER A동 2층 231호입니다.',check:'3번 출구에서 A동 엘리베이터까지 걸어 보세요. 퇴근 시간에도 외부 환자가 쉽게 들어갈 수 있는지, 주차장에서 진료층까지 얼마나 걸리는지 비교하세요.'},
  {id:'611f7689830bd59c6e67',type:'신사역 · 출구 옆 2층',fact:'등록 주소는 도산대로 106, 2층입니다.',check:'2번 출구에서 처음 보이는 간판과 2층 입구를 찾아보세요. 점심과 저녁에 같은 시간 동안 건물로 들어가는 사람을 세면 대로 통행량과 출입 수요를 구분할 수 있습니다.'},
  {id:'a8a62b9958e30bd6f075',type:'서현역 · 출구에서 상층까지',fact:'기관은 서현역 5번 출구와 성지하이츠텔 402호로 길을 안내합니다.',check:'출구에서 건물 입구까지 처음 온 사람처럼 걸어보세요. 외부 간판이 사라지는 지점, 엘리베이터 위치와 대기를 기록하면 상층 호실의 접근성을 비교할 수 있습니다.',source:'기관 안내',url:'https://bdsamsung.kr/'},
  {id:'eb31099b20ced6796fbf',type:'판교대장동 · 대로변 상층',fact:'심평원 등록 주소는 판교대장로 84, 지상 3층 302호입니다.',check:'정류장과 주차장에서 같은 호실까지 따로 걸어보세요. 두 사람이 본 하차 공간·단차·안내 표지를 옆 건물의 공실과 비교하세요.',source:'심평원 기관 정보',url:'https://www.hira.or.kr/ra/hosp/hospInfoAjax.do?ykiho=JDU4MTI3MSM1MSMkMSMkMCMkMTMkNDgxOTYxIzIxIyQyIyQxIyQwMCQzNjEwMDIjODEjJDEjJDYjJDgz'},
  {id:'dcc7fece05af3023643e',type:'판교대장동 · 단지 상가',fact:'심평원 등록 주소는 판교 풍경채 어바니티 5단지 지하 1층 122·123호입니다.',check:'지하층 표기만으로 보행 난이도를 판단하기 어렵습니다. 단지 출입구와 외부 보도에서 각각 들어가 실제 높이 차, 경사로, 외부인 주차 절차를 확인하세요.',source:'심평원 기관 정보',url:'https://www.hira.or.kr/ra/hosp/hospInfoAjax.do?isNewWindow=Y&ykiho=JDQ4MTYyMiM1MSMkMSMkMCMkMTMkNDgxNzAyIzMxIyQxIyQ3IyQ5MiQzNjE0ODEjNTEjJDEjJDYjJDgz'},
];

class ClinicPatternReport extends HTMLElement {
  connectedCallback(){
    if(this.month) return;
    const title=node('h2','매출과 입지에서 확인할 수 있는 차이');
    this.placeTable=node('div');
    this.metricIntro=node('p');
    const label=node('label','비교 기준월 ');this.month=node('select');
    this.month.addEventListener('change',()=>this.showMonths());label.append(this.month);
    this.monthLabel=label;this.result=node('div');this.result.setAttribute('aria-live','polite');
    this.cases=node('div',null,'pattern-cases');
    this.caseReading=node('p',null,'pattern-status');
    this.append(title,node('p','선택한 노선에서 가장 가까운 기점 1km 안의 한의원을 한 번씩 집계했습니다. 주변 지표는 기관별 관측값의 중앙값입니다. 판교대장동은 버스정류장을 기준으로 봅니다.'),this.placeTable,
      node('h3','전체 생활권에서 같은 달의 매출과 월세를 확인한 기관'),this.metricIntro,label,this.result,
      node('h3','두 사람이 직접 비교해 볼 곳'),this.caseReading,this.cases);
  }
  setData(clinics,records,track){
    this.connectedCallback();
    if(!Array.isArray(clinics)) return;
    if(this.clinicRows!==clinics || this.track!==track){
      this.clinicRows=clinics;this.track=track;
      const stops=study.anchors.filter(a=>!track || track==='전체 생활권' || a.id==='daejang' && track==='판교대장동' || a.lines.includes(track));
      const locations=compareAnchors(clinics,stops);
      const cols=locations[0]?.metrics.map(c=>c.label) || [];
      this.placeTable.replaceChildren(makeTable('기준점별 한의원 주변 입지', ['가까운 기준점','기관 수',...cols],locations.map(row=>[
        row.name,display(row.count,'곳'),...row.metrics.map(m=>display(m.value,m.unit)+(m.known!==row.count?' ('+m.known+'곳 확인)':'')),
      ])));
      this.showCases(clinics,new Set(stops.map(a=>a.id)));
    }
    this.groups=monthlyGroups(clinics,records);
    const months=[...this.groups.keys()].sort().reverse();
    const selected=this.month.value;
    this.month.replaceChildren(...months.map(m=>new Option(m,m)));
    if(months.includes(selected)) this.month.value=selected;
    this.monthLabel.hidden=!months.length;
    this.metricIntro.textContent='시작 자료에는 기관별 월세와 총매출을 함께 확인한 공개 사례가 0곳입니다. 기관 카드에 같은 달의 임대차·정산 자료를 기록하면 이 기기에서 입지 차이를 비교할 수 있습니다.';
    this.showMonths();
  }
  showMonths(){
    const rows=this.groups.get(this.month.value) || [];
    const result=compareMonthlyGroup(rows);
    if(!result){
      const count=rows.length ? this.month.value+' 확인 '+rows.length+'곳. ' : '';
      this.result.replaceChildren(node('p',count+'매출 중앙값 초과와 그 이하에 각 2곳 이상 있어야 집단 비교를 표시합니다. 가정 견적과 지역 평균은 제외합니다.','pattern-status'));
      return;
    }
    this.result.replaceChildren(makeTable('내가 확인한 기관의 같은 달 중앙값', ['지표','매출 중앙값 초과 ('+result.higher+'곳)','중앙값 이하 ('+result.others+'곳)'],
      result.metrics.map(m=>[m.label,display(m.higher,m.unit)+' · '+m.highN+'곳',display(m.others,m.unit)+' · '+m.otherN+'곳'])),
      node('p',this.month.value+' 매출 구분선 '+display(result.cut,'만원')+'. 선택한 기관의 한 달 비교입니다. 진료일수·인력·비급여 구성·개원 시기·계절이 다르면 매출과 이익의 차이를 입지로 설명하기 어렵습니다.'));
  }
  showCases(clinics,stops){
    this.cases.replaceChildren();
    const road=clinics.find(c=>c.id==='eb31099b20ced6796fbf');
    const estate=clinics.find(c=>c.id==='dcc7fece05af3023643e');
    this.caseReading.textContent='주소와 출입 방식이 다른 사례입니다. 각 한의원을 누르면 배후·경쟁 자료를 함께 볼 수 있습니다.';
    if (stops.size===1 && stops.has('daejang') && road && estate && Number.isFinite(road.housing.households) && road.housing.households===estate.housing.households &&
        Number.isFinite(road.shops.daily) && Number.isFinite(estate.shops.daily)) {
      this.caseReading.textContent=`먼저 ${road.name}과 ${estate.name}을 같은 시간대에 걸어보세요. 두 곳의 500m 안에서 확인한 아파트는 각각 ${display(road.housing.households,'세대')}지만, 250m 생활업소는 각각 ${display(road.shops.daily,'곳')}, ${display(estate.shops.daily,'곳')}입니다. 두 사람이 같은 15분 동안 건물 입구 통행을 세고, 비슷한 면적의 호실 월세와 관리비를 물어보면 그 차이의 가치를 판단할 근거가 생깁니다.`;
    }
    for(const site of fieldCases){
      const clinic=clinics.find(c=>c.id===site.id);if(!clinic || !stops.has(clinic.anchors[0].id)) continue;
      const item=node('article'), select=node('button',clinic.name+' 보기 →');select.type='button';
      select.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('study-select-clinic',{detail:{id:site.id}})));
      const link=node('a',(site.source || clinic.sourceLabel)+' ↗');link.href=site.url || clinic.sourceUrl;link.target='_blank';link.rel='noopener';
      item.append(node('h4',site.type),node('b',clinic.name),node('p',site.fact),node('p',site.check),select,link);this.cases.append(item);
    }
  }
}
customElements.define('clinic-pattern-report', ClinicPatternReport);

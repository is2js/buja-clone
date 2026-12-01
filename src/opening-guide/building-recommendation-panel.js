const format=new Intl.NumberFormat('ko-KR');
const count=value=>Number.isFinite(value)?format.format(value):'자료 없음';
const measures=[
  ['housing','배후 아파트',35],
  ['competition','한의원 경쟁',25],
  ['pain','정형·통증 의원 경쟁',15],
  ['shops','상가 분포',15],
  ['access','기준점 접근성',10],
];

function element(tag,text,className) {
  const el=document.createElement(tag);
  if(text!==null)el.textContent=text;
  if(className)el.className=className;
  return el;
}

export function renderBuildingChoices(section,data,selected,enabled,failed) {
  const choices=section.querySelector('[data-recommended-choices]');
  const message=section.querySelector('[data-recommended-message]');
  if(choices.renderedData!==data){
    choices.renderedData=data;
    choices.replaceChildren();
    for(const row of data?.ranked || []) {
      const rec=row.recommendation;
      const button=element('button',null);
      button.type='button';
      button.dataset.recommendedChoice=row.id;
      button.append(element('span',rec.rank+'순위','olmap-rec-rank'));
      const location=element('span',null,'olmap-rec-location');
      const hasName=row.name && !row.address.endsWith(row.name);
      const title=element('strong',hasName?row.name:row.address);
      if(row.retailLabel)title.append(element('small',row.retailLabel,'olmap-rec-wing'));
      location.append(title);
      if(hasName)location.append(element('small',row.address));
      button.append(location,element('b',count(rec.score)+'점','olmap-rec-score'));
      choices.append(button);
    }
  }
  for(const button of choices.children)button.setAttribute('aria-pressed',String(button.dataset.recommendedChoice===selected?.id));
  const coverage=data?.assessment?'제1종 '+count(data.assessment.eligibleCount)+'곳 중 '+count(data.assessment.comparedCount)+'곳 비교 · ':'';
  message.textContent=failed?'건물 자료를 불러오지 못했습니다.':
    !data?(enabled?'주소별 자료 확인 중…':'건축물 용도 레이어를 켜면 추천을 확인할 수 있습니다.'):
    !data.assessment?'추천 자료를 불러오지 못했습니다.':
    !data.ranked.length?coverage+'조건을 충족한 추천 건물 없음':
    coverage+'공실·임대료·해당 호실 용도 미확인';
  const excluded=section.querySelector('[data-recommended-excluded]');
  const reasons=data?.assessment?.exclusions;
  excluded.hidden=!reasons || !!data.ranked.length;
  if(!excluded.hidden){
    const labels={dedicated:'전용·공공시설',occupied:'같은 주소에 한의원·한방병원',unmatchedAddress:'도로명주소 대조 보류',housing:'배후 세대 자료 부족',departments:'진료과 자료 부족'};
    excluded.textContent=Object.entries(labels).filter(([key])=>reasons[key]>0).map(([key,label])=>label+' '+count(reasons[key])+'곳').join(' · ');
  }
}

export function renderBuildingAssessment(container,row,assessment) {
  const rec=row?.recommendation;
  if(container.renderedResult===rec)return;
  container.renderedResult=rec;
  container.replaceChildren();
  if(!rec)return;
  container.append(element('strong','한의원 답사 '+rec.rank+'순위 · 건물 점수 '+count(rec.score)+'/100','olmap-rec-head'));
  const evidence=[
    '500m 내 '+count(rec.households)+'세대 · '+count(rec.complexCount)+'단지 중 '+count(rec.knownComplexes)+'곳 세대수 확인',
    '500m 내 한의원 '+count(rec.koreanClinics)+'곳',
    '500m 내 정형·통증 신고 의원 '+count(rec.painClinics)+'곳',
    '250m 내 등록 업소 '+count(rec.shops)+'곳',
    '역·정류장 기준점 직선 '+count(Math.round(rec.meters))+'m',
  ];
  const detail=element('details',null,'olmap-rec-evidence');
  detail.append(element('summary','건물 점수 근거와 출처'));
  const list=element('dl',null);
  for(const [i,[key,label,max]] of measures.entries()) {
    const item=element('div',null);
    item.append(element('dt',label),element('dd',evidence[i]),element('dd',count(rec.components[key])+' / '+max+'점','olmap-rec-score'));
    list.append(item);
  }
  detail.append(list,element('p','확인 세대와 업소가 많고, 경쟁 의료기관이 적고, 기준점에 가까울수록 점수가 높습니다. 같은 주소에 한의원·한방병원이 확인된 곳과 근거가 부족한 곳은 비교에서 제외합니다. 임대료와 관리비, 출입구·엘리베이터는 방문 전에 확인하세요.'));
  const ledger=rec.ledgerDetails;
  if(ledger){
    const labels=[ledger.wing && '대장 동명 '+ledger.wing,ledger.otherUse && '기타 용도 '+ledger.otherUse,
      Number(ledger.floors)>0 && '지상 '+ledger.floors+'층'].filter(Boolean);
    if(labels.length)detail.append(element('p',labels.join(' · ')));
  }
  const sources=assessment?.sources;
  if(sources) {
    const links=element('div',null,'olmap-rec-sources');
    const housing=(sources.housing || []).filter(s=>rec.housingSources?.includes(s.key));
    const entries=[[sources.ledger,'건축물대장'],[sources.medical,'의료기관'],[sources.shops,'상가업소'],...housing.map(s=>[s,s.label || '공동주택'])];
    for(const source of housing) {
      if(source.pointUrl)entries.push([{url:source.pointUrl,asOf:source.pointCollectedAt},'단지 참조점']);
      if(source.validationUrl)entries.push([{url:source.validationUrl},'단지 주소 대조']);
    }
    for(const [source,label] of entries) {
      if(!source?.url || !/^https?:\/\//.test(source.url))continue;
      const link=element('a',label+(source.asOf?' · '+source.asOf:'')+' ↗');
      link.href=source.url;link.target='_blank';link.rel='noopener';
      links.append(link);
    }
    detail.append(links);
  }
  container.append(detail);
}

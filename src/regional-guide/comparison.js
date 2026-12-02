import './comparison.css';

const number = new Intl.NumberFormat('ko-KR');
const n = (value, unit = '') => Number.isFinite(value) ? number.format(value) + unit : '자료 없음';
const radiusLabel = m => m >= 1000 ? (m/1000)+'km' : m+'m';
const rankLabel = row => row.comparison ? '별도 비교' : row.rank == null ? '산정 보류' : (row.tied ? '공동 ' : '')+row.rank+'위';
const scoreLabel = row => Number.isFinite(row.score) ? row.score+' / '+(row.maxScore || 100) : '자료 없음';

function el(tag,text,className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function regionalCounts(ranking) {
  return ranking.map(r => {
    const {area} = r;
    return {id:area.code,name:area.name,rank:rankLabel(r),score:scoreLabel(r),people:area.population,
      seniors:area.age65Plus,shops:area.shops,unknown:r.hasUnknown,competitors:r.competitors,
      korean:area.rows.filter(f=>f.kind==='koreanClinic').length,western:area.rows.filter(f=>f.kind==='clinic').length};
  });
}

const regionColumns = [
  ['rank','순위'],['score','점수'],['people','등록 주민','명'],['seniors','65세 이상','명'],
  ['korean','한의원','곳'],['western','정형·통증 신고 의원','곳'],['shops','등록 업소','곳'],
];

class RegionalComparison extends HTMLElement {
  connectedCallback(){
    if (this.firstElementChild) return;
    this.classList.add('rc-guide');
    const mode=this.getAttribute('mode');
    if (mode!=='table') {
      this.dialogue=this.disclosure('동행 설명 시나리오');
      this.append(this.dialogue.details);
    }
    if (mode!=='scenario') {
      this.comparison=this.disclosure('후보지 비교표');
      this.append(mode==='table' ? this.comparison.content : this.comparison.details);
    }
  }
  disclosure(title){
    const details=el('details'), summary=el('summary',title), content=el('div',null,'rc-content');
    details.append(summary,content);
    return {details,content};
  }
  setGimhae(sites, ranked, id, radius, practice) {
    if(!Array.isArray(sites) || !Array.isArray(ranked)) return;
    this.connectedCallback();
    const direct = practice==='western' ? '정형·통증 신고 의원':'한의원';
    const byId = new Map(sites.map(s=>[s.id,s]));
    const rows = ranked.map(r=>{
      const s=byId.get(r.siteId), ring=s.rings[radius], h=s.housing?.[radius];
      return {id:s.id,name:s.name,rank:rankLabel(r),score:r.comparison?'별도 비교':scoreLabel(r),
        korean:ring.korean,western:ring.musculoskeletal,shops:ring.shops,households:h?.households,
        complexes:h?.complexCount || null,traffic:s.traffic?.daily,period:s.traffic?.period,
        comparison:r.comparison,direct:practice==='western'?ring.musculoskeletal:ring.korean};
    });
    const selected=rows.find(r=>r.id===id);
    if(!selected) return;
    const range=radiusLabel(radius);
    const h = selected.households!=null ? '확인된 아파트는 '+n(selected.complexes,'개 단지')+', '+n(selected.households,'세대')+'예요. 단지에서 상가 현관까지 같이 걸어볼까요?'
      : '이 반경에서 위치·세대수를 함께 확인한 아파트가 없어요. 주변 주거지와 실제로 연결되는 길부터 찾아볼까요?';
    this.scenario(selected.name+' · '+range,[
      ['출발 전 · 첫 가설','“'+selected.name+' '+range+' 안의 등록 업소는 '+n(selected.shops,'곳')+'이에요. '+h+'”'],
      ['현장에서 · 두 사람의 역할','“이 반경에 '+direct+'이 '+n(selected.direct,'곳')+'으로 잡혀요. 한 사람은 같은 시간대에 기관 앞과 후보 호실 앞의 보행·차량 진입을 기록하고, 다른 사람은 승강기와 주차장을 직접 오가 보죠.”'],
      ['귀가 전 · 다시 볼 조건',Number.isFinite(selected.traffic)?
        '“'+selected.period+' 역 일평균 승하차는 '+n(selected.traffic,'건')+'이에요. 출구에서 호실로 이어지는 보행을 확인하고, 중개사에게 받은 두 호실의 월 고정비·주차·전용면적을 맞춰 다시 비교해요.”':
        '“역 승하차 자료가 비어 있어요. 평일 오전·저녁 같은 시간 동안 출구에서 호실로 들어오는 흐름을 따로 기록해요.”'],
    ],selected.comparison?'진영역은 간선여객에 KTX가 포함됩니다. 내린 사람이 차량으로 바로 이동하는지, 읍내 주거지에서 실제 내원이 가능한지 먼저 확인하세요.':'환자가 건물 입구까지 이동하는 경로와 저녁 주차가 확인되지 않았거나, 해당 호실의 용도·총 임차비를 서면으로 확인하지 못했다면 다음 답사까지 계약 판단을 보류하세요.');
    const columns = [['rank','순위'],['score','점수'],['complexes','확인 단지','곳'],['households','공급 세대','세대'],
      ['korean','한의원','곳'],['western','정형·통증 신고 의원','곳'],['shops','등록 업소','곳'],['traffic','역 일평균 승하차','건']];
    this.tables([{level:'site',title:'김해 경전철 후보역과 진영역 · '+range,rows,columns,id,
      note:direct+' 개원 기준입니다. 진영역은 간선여객 비교용입니다. 겹치는 역 반경은 같은 기관이나 단지를 함께 포함할 수 있습니다. 승하차는 역 전체 기준입니다.'}]);
  }
  setNamhae(townRanks, riRanks, townCode, riCode, kind, office = null) {
    if(!Array.isArray(townRanks) || !Array.isArray(riRanks)) return;
    this.connectedCallback();
    const towns=regionalCounts(townRanks), villages=regionalCounts(riRanks);
    const town=towns.find(r=>r.id===townCode), selected=riCode?villages.find(r=>r.id===riCode):town;
    if(!town || !selected) return;
    const name=riCode?town.name+' '+selected.name:town.name, label=kind==='clinic'?'정형·통증 신고 의원':'한의원';
    const localSupply=selected.unknown ? '등록주소를 확정하지 못한 기관이 있어요. 주소가 확인된 '+label+'은 '+n(selected.competitors,'곳')+'이에요.'
      : '등록주소 기준 '+label+'은 '+n(selected.competitors,'곳')+'이에요.';
    const access=Number.isFinite(selected.seniors)?'65세 이상 주민 '+n(selected.seniors,'명')+'이 사는 지역이에요.':'연령별 주민 자료가 비어 있어요.';
    if (office) {
      const range=radiusLabel(office.radius);
      const competitors=kind==='clinic' ? office.western : office.korean;
      this.scenario(office.name+' · '+range,[
        ['출발 전 · 첫 가설',`“군청 ${range} 안에서 확인한 등록 업소는 ${n(office.shops,'곳')}이고 ${label}은 ${n(competitors,'곳')}이에요. 어느 길에서 걸어오는 사람이 후보 건물 쪽으로 이어지는지 봐요.”`],
        ['현장에서 · 두 사람의 역할','“한 사람은 군청에서 상가 입구까지 걷고, 다른 사람은 버스정류장과 주차장에서 같은 입구까지 걸어봐요. 횡단 대기와 승강기까지 걸린 시간을 적어 두죠.”'],
        ['귀가 전 · 다시 볼 조건','“중개사가 확인한 층·호와 비용을 기록해 두고, 같은 길을 평일 오후와 토요일에도 비교해요.”'],
      ],'군청 직선 반경에 포함된 업소 수로 호실 앞 유동인구를 추산할 수 없습니다. 건물 입구의 실제 통행과 임대 조건을 확인하세요.');
    } else this.scenario(name,[
      ['출발 전 · 첫 가설','“'+name+'에는 등록 주민 '+n(selected.people,'명')+', 상권 명부에 업소 '+n(selected.shops,'곳')+'이 있어요. 장보기나 통원 길이 실제로 후보 호실 앞을 지나는지 보러 가요.”'],
      ['현장에서 · 두 사람의 역할','“'+localSupply+' '+access+' 한 사람은 가까운 기관에서 후보 상가까지 걷고, 한 사람은 버스 하차점과 주차장에서 현관까지 이동 시간을 재 봐요.”'],
      ['귀가 전 · 다시 볼 조건','“같은 곳을 평일 장보기 시간과 조용한 시간에 한 번씩 봐요. 어느 쪽에서 오는 주민에게 더 편한지, 두 사람이 고른 호실의 임대료·관리비·주차 조건과 함께 적어 둬요.”'],
    ],'지역 전체의 주민과 업소가 많아도 개별 호실을 지나는 통행량은 따로 확인해야 합니다. 인접 리로 가는 길, 부부 두 명의 진료 공간, 해당 층·호의 용도와 임대조건을 확인하지 못하면 계약 판단을 보류하세요.');
    this.tables([
      {level:'town',title:'남해군 읍·면 비교',rows:towns,columns:regionColumns,id:office?null:townCode,note:label+' 개원 기준 · 군 전체 읍·면을 같은 산식으로 비교합니다.'},
      {level:'ri',title:town.name+' 법정리 비교',rows:villages,columns:regionColumns,id:office?null:riCode,note:town.name+' 소속 법정리 사이의 순위입니다. 의료기관은 등록주소, 인구와 업소는 해당 법정리 전체 기준입니다.'},
    ]);
  }
  scenario(name,steps,hold){
    if (!this.dialogue) return;
    const box=this.dialogue.content, list=el('ol',null,'rc-steps');
    for(const [topic,prompt] of steps){
      const item=el('li');
      item.append(el('strong',topic),el('p',prompt));
      list.append(item);
    }
    const decision=el('p',null,'rc-hold');
    decision.append(el('b','보류 조건 '),document.createTextNode(hold));
    box.replaceChildren(el('h4',name),list,decision);
  }
  tables(groups){
    if (!this.comparison) return;
    const body=this.comparison.content;
    const focus = body.contains(document.activeElement) ? document.activeElement.dataset : null;
    const sections=groups.map(({level,title,rows,columns,id,note})=>{
      const section=el('section'), scroller=el('div',null,'rc-table-scroll');
      scroller.tabIndex=0;scroller.setAttribute('role','region');scroller.setAttribute('aria-label',title);
      const table=el('table'), head=table.createTHead().insertRow();
      for(const text of ['후보지',...columns.map(c=>c[1])]){
        const th=el('th',text); th.scope='col';head.append(th);
      }
      const tbody=table.createTBody();
      for(const record of rows){
        const row=tbody.insertRow(), th=el('th'), button=el('button',record.name);
        const active=record.id===id;
        th.scope='row';button.type='button';
        button.dataset.level=level;button.dataset.id=record.id;
        button.setAttribute('aria-pressed',String(active));
        button.addEventListener('click',()=>{
          if(!active)this.dispatchEvent(new CustomEvent('comparison-select',{bubbles:true,detail:{level,id:record.id}}));
        });
        th.append(button);row.append(th);row.classList.toggle('rc-chosen',active);
        for (const [key,,unit] of columns) {
          const cell=row.insertCell();
          cell.textContent=unit ? n(record[key],unit) : record[key];
        }
      }
      scroller.append(table);
      section.append(el('h4',title),el('p',note,'rc-table-note'),scroller);
      return section;
    });
    body.replaceChildren(...sections);
    if(focus?.id){
      const target=[...body.querySelectorAll('button')].find(b=>b.dataset.id===focus.id && b.dataset.level===focus.level);
      target?.focus({preventScroll:true});
    }
  }
}
if(!customElements.get('regional-comparison')) customElements.define('regional-comparison',RegionalComparison);

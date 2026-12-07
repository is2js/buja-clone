import {isValidBudgetEntry,openingBudget} from './budget-model.js';
import './budget.css';

const groups = [
  {label:'두 분의 공통 자금', scope:'shared', fields:[
    ['cash','개원일 가용 자기자금','주택에 남길 돈을 포함한 현금. 이미 낸 계약금은 제외'],
    ['protected','따로 남길 주택·비상자금','잔금 자기부담분, 취득·이사비와 가계 비상금 합계'],
    ['credit','초기비에 쓸 확정 조달액','개원일에 실제 집행 가능한 승인 자금. 자기자금과 중복 제외'],
  ]},
  {label:'이 호실의 초기 견적', scope:'site', fields:[
    ['deposit','남은 상가 보증금','앞으로 지급할 금액. 반환 전까지 운영에 쓸 수 없는 돈'],
    ['premium','남은 권리금','장비·시설 양수 대금이 포함됐는지 확인'],
    ['setup','공사·장비·기타 초기비','인테리어, 의료기기, 중개·이전비, 개원 전 비용 등 남은 실지출'],
  ]},
  {label:'진료를 시작한 뒤', fields:[
    ['rent','월 임차비','월세·관리비·해당 부가세 실지출 합계','site'],
    ['fixed','월 기타 사업지출','직원 급여·사업주 부담금, 공과금·세금 적립, 리스·대출 원리금 등','site'],
    ['household','월 가계 필요액','두 사람 생활비·임시주거비·주택 원리금에서 계속될 가계 소득을 뺀 금액','shared'],
    ['months','지킬 운영기간','1~24개월','shared'],
  ]},
];
const optional = ['contribution','월 진료 순유입 가정','실제 받을 진료대금에서 재료·약재·카드수수료 등 변동 지출을 뺀 금액','site'];
const fieldScope = new Map(groups.flatMap(group=>group.fields.map(field=>[field[0],field[3] ?? group.scope])));
fieldScope.set(optional[0],optional[3]);
const format = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
const money = won => format.format(Math.abs(won) / 10_000)+'만원';
const status = balance => balance < 0 ? money(balance)+' 부족' : balance === 0 ? '여유 0원' : money(balance)+' 여유';

function fieldMarkup([key,label,hint]) {
  const period = key === 'months';
  return `<label class="op-budget-field"><span>${label}</span>
    <span class="op-budget-value"><input type="text" inputmode="${period?'numeric':'decimal'}" autocomplete="off" data-field="${key}" maxlength="22"><i>${period?'개월':'만원'}</i></span>
    <small>${hint}</small><small class="op-budget-error" hidden>${period?'1~24 사이의 정수를 입력하세요.':'0 이상의 금액을 만원으로 입력하세요.'}</small></label>`;
}

class OpeningBudget extends HTMLElement {
  static observedAttributes = ['candidate'];
  shared = {};
  quotes = new Map();
  get site() {return this.getAttribute('candidate') || '선택 후보';}
  connectedCallback() {
    if (this.initialized) return;
    this.initialized = true;
    this.innerHTML = `<details class="op-budget"><summary><strong>이 호실의 개원자금 계산</strong><span data-site></span></summary>
      <div class="op-budget-body"><p>계약 전에 견적을 넣어 주택 자금을 지키면서 몇 달을 버틸 수 있는지 확인하세요. 아직 모르는 금액은 비워 두고, 비용이 없다고 확인한 항목에는 0을 입력하세요. 입력은 현재 탭에서만 유지됩니다.</p>
        ${groups.map(group=>`<fieldset><legend>${group.label}</legend><div class="op-budget-grid">${group.fields.map(fieldMarkup).join('')}</div></fieldset>`).join('')}
        <p class="op-budget-note">원장 두 사람의 생활비는 가계 필요액에 한 번만 넣으세요. 월세 중복 기간에는 두 집의 실제 주거비를 반영하고, 주택 잔금으로 이미 떼어 둔 금액은 다시 더하지 마세요.</p>
        <dl class="op-budget-results">
          <div><dt>호실 초기 계약·설치비</dt><dd data-output="initial"></dd></div>
          <div><dt>주택자금 보전 후 개원 당일</dt><dd data-output="upfrontBalance"></dd></div>
          <div><dt>월 사업·가계 필요 순유입</dt><dd data-output="monthly"></dd></div>
          <div><dt>진료 수납 0원 가정 <small data-period></small></dt><dd data-output="withoutReceipts" aria-live="polite"></dd></div>
        </dl>
        <details class="op-budget-extra"><summary>초기 수납을 가정하면</summary>
          ${fieldMarkup(optional)}
          <p>매월 같은 금액을 받는다고 가정합니다. 개원 당일 지급할 돈은 먼저 확보해야 합니다. <strong data-output="withReceipts"></strong></p>
        </details>
        <details class="op-budget-extra"><summary>계약 전 확인할 서류와 계산 기준</summary>
          <p>가용 자기자금에서 주택·비상자금을 확보하고, 상가 보증금·권리금·공사비 등 잔여 초기비를 뺍니다. 집행 가능한 승인 자금은 용도에 맞는 초기비 한도에서만 반영합니다. 여기서 선택 기간의 월 부족액을 빼면 표시된 여유 또는 부족액이 됩니다. 월 필요 순유입은 재료비 등 변동비 차감 후 사업비와 가계비를 충당할 금액입니다.</p>
          <ul><li>현장 예약 전에 중개사 두 곳에서 동일 층·면적의 보증금, 월세, 관리비 내역, 권리금과 무상임대 기간을 서면으로 받으세요. <a href="https://m.easylaw.go.kr/MOB/CsmInfoRetrieve.laf?ccfNo=2&amp;cciNo=2&amp;cnpClsNo=2&amp;csmSeq=627" target="_blank" rel="noopener">상가 임대차계약서 작성 안내 ↗</a></li>
          <li>계약금 지급 전에 관할 보건소에 호실 도면과 건축물대장을 제시해 한의원 개설 신고 요건을 확인하세요. <a href="https://www.law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1032850617" target="_blank" rel="noopener">의료법 제33조 ↗</a></li>
          <li>주택 잔금대출과 사업자금은 금융기관에서 각각 실행시점·조건·상환표를 확인하세요. 거치 종료 뒤의 월 원리금과 수납 지연이 겹치는 달도 따로 계산하세요. <a href="https://www.kinfa.or.kr/financialProduct/learnMorePopup.do" target="_blank" rel="noopener">서민금융진흥원 상환 방식별 계산 ↗</a></li></ul>
          <small>공식 안내 확인일 2026-12-07</small>
        </details>
      </div></details>`;
    this.addEventListener('input', event => {
      const field = event.target.dataset.field;
      if (!fieldScope.has(field)) return;
      if (fieldScope.get(field) === 'shared') this.shared[field] = event.target.value;
      else {
        if (!this.quotes.has(this.site)) this.quotes.set(this.site,{});
        this.quotes.get(this.site)[field] = event.target.value;
      }
      this.refresh();
    });
    this.showSite();
  }
  attributeChangedCallback() {if (this.initialized) this.showSite();}
  showSite() {
    this.querySelector('[data-site]').textContent=this.site;
    const values = {...this.shared,...this.quotes.get(this.site)};
    for (const input of this.querySelectorAll('[data-field]')) input.value = values[input.dataset.field] ?? '';
    this.refresh();
  }
  refresh() {
    const values = {...this.shared,...this.quotes.get(this.site)};
    const budget = openingBudget(values);
    this.querySelector('[data-period]').textContent=budget.months ? '· '+budget.months+'개월' : '';
    for(const input of this.querySelectorAll('[data-field]')) {
      const field=input.dataset.field,raw=(values[field] || '').trim();
      const invalid=raw!=='' && !isValidBudgetEntry(field,raw);
      input.setAttribute('aria-invalid',String(invalid));
      input.closest('label').querySelector('.op-budget-error').hidden=!invalid;
    }
    for (const node of this.querySelectorAll('[data-output]')) {
      const key=node.dataset.output, amount=budget[key];
      const compare = key === 'upfrontBalance' || key === 'withoutReceipts' || key === 'withReceipts';
      node.textContent = amount === null ? '입력 대기' : compare ? status(amount) : money(amount);
      node.classList.toggle('op-budget-short', amount !== null && compare && amount < 0);
    }
  }
}
customElements.define('opening-budget',OpeningBudget);

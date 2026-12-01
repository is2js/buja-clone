export function visitsForLease({rent, fees, overhead, contribution, days}) {
  const amounts = [rent, fees, overhead, contribution, days];
  if (amounts.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) return null;
  if (contribution <= 0 || !Number.isInteger(days) || days < 1 || days > 31) return null;
  const occupancy = (rent + fees) * 10000;
  const total = occupancy + overhead * 10000;
  const perDay = total / (contribution * days);
  if (!Number.isSafeInteger(Math.ceil(total)) || !Number.isSafeInteger(Math.ceil(perDay))) return null;
  return {
    monthlyVisits: Math.ceil(total / contribution),
    dailyVisits: Math.ceil(perDay),
    occupancyVisits: Math.ceil(occupancy / contribution),
  };
}

export function capacityComparison(dailyVisits, capacity) {
  if (capacity == null) return '';
  if (!Number.isSafeInteger(capacity) || capacity < 0) return '하루 진료 가능 횟수는 0 이상의 정수로 입력하세요.';
  if (!Number.isSafeInteger(dailyVisits) || dailyVisits < 0) return '';
  const spare = capacity - dailyVisits;
  if (spare === 0) return '하루 진료 가능 횟수와 손익분기 방문 수가 같습니다. 남는 진료 여력은 0회입니다.';
  const visits = Math.abs(spare).toLocaleString('ko-KR');
  return spare < 0 ? `손익분기에 필요한 방문을 받으려면 하루 ${visits}회분의 진료 여력이 더 필요합니다.` :
    `손익분기 방문을 소화한 뒤 하루 ${visits}회분의 진료 여력이 남습니다.`;
}

if (typeof customElements !== 'undefined' && !customElements.get('opening-rent-check')) {
  customElements.define('opening-rent-check', class extends HTMLElement {
    quotes = new Map();

    setCandidate(id, name) {
      const previousId = this.candidateId;
      this.candidateId = id;
      this.candidateName = name;
      const root = this.shadowRoot;
      if (!root) return;
      root.querySelector('.candidate').textContent = name ? name + ' · 이 후보의 매물 견적' : '';
      if (previousId === id) return;
      const inputs = root.querySelectorAll('input');
      if (previousId) this.quotes.set(previousId, Object.fromEntries(Array.from(inputs, field => [field.name, field.value])));
      const quote = this.quotes.get(id);
      for (const field of inputs) field.value = quote?.[field.name] ?? '';
      this.updateResult();
    }

    openCalculator() {
      this.shadowRoot.querySelector('details').open = true;
      this.shadowRoot.querySelector('input').focus({preventScroll:true});
    }

    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({mode:'open'});
      root.innerHTML = `
        <style>
          :host{display:block;color:#e8ede7;font-family:inherit;margin:18px 0}
          details{background:#101b1f;border:1px solid #384646;border-left:3px solid #c8a55f}
          summary{cursor:pointer;padding:14px 16px;min-height:20px;font-weight:700;color:#f1d99d}
          .candidate{display:block;font-size:.78rem;font-weight:500;color:#c8d7d1}.candidate:empty{display:none}
          .body{padding:0 16px 16px;font-size:.88rem;line-height:1.65}
          p{margin:0 0 12px;color:#c0d0cd} .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:10px 14px}
          label{display:flex;flex-direction:column;gap:4px;color:#deebe8}
          input{font:inherit;font-size:16px;color:#edf6ee;background:#081318;border:1px solid #50615f;padding:7px 10px;min-height:30px;min-width:0;width:100%;box-sizing:border-box}
          input:focus-visible,summary:focus-visible{outline:2px solid #70d9c3;outline-offset:2px}
          output{display:block;color:#88e5c9;border-top:1px solid #344642;padding-top:12px;margin-top:14px;font-weight:700}
          .capacity-result{color:#f1d99d;margin:4px 0 0;font-weight:700}
          .capacity-result:empty{display:none}
          small{display:block;color:#b8c5c4;margin-top:8px;line-height:1.6}
        </style>
        <details><summary>매물 손익분기 방문 수 계산<span class="candidate"></span></summary><div class="body">
        <p>검토 중인 한 호실의 월 견적을 넣으세요. 1회 공헌이익은 예상 수납액에서 회당 소모재료 등 변동비를 뺀 금액입니다.</p>
        <div class="grid">
          <label>월세 (만원/월)<input name="rent" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>관리비 (만원/월)<input name="fees" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>기타 고정비 (만원/월)<input name="overhead" type="number" min="0" step="any" inputmode="decimal"></label>
          <label>1회 공헌이익 (원)<input name="contribution" type="number" min="1" step="any" inputmode="decimal"></label>
          <label>월 진료일 (일)<input name="days" type="number" min="1" max="31" step="1" inputmode="numeric"></label>
          <label>하루 진료 가능 횟수 (회, 선택)<input name="capacity" type="number" min="0" step="1" inputmode="numeric" aria-describedby="capacity-hint"></label>
        </div>
        <small id="capacity-hint">하루에 실제 받을 수 있는 방문 횟수를 베드 수, 치료·정리 시간, 원장과 직원 근무시간을 기준으로 잡으세요.</small>
        <small>기타 고정비에는 인건비·장비 리스·대출이자·보증금 조달비와 목표 원장 보수를 본인의 조건에 맞춰 넣으세요. 보증금과 인테리어 등 초기 자금은 별도로 마련해야 합니다.</small>
        <output aria-live="polite"></output>
        <p class="capacity-result" role="status"></p>
        <small>계산식은 월 고정비 합계 ÷ 1회 공헌이익입니다. 일평균은 월 진료일로 나누고 필요한 방문 수를 올림합니다. 실제 환자 유입은 현장에서 별도로 검증하세요. 입력값은 이 화면에서만 사용합니다.</small>
        </div></details>`;
      const inputs = [...root.querySelectorAll('input')];
      const output = root.querySelector('output');
      const capacityInput = root.querySelector('[name="capacity"]');
      const capacityResult = root.querySelector('.capacity-result');
      this.updateResult = () => {
        const amounts = Object.fromEntries(inputs.map(input => [input.name, input.valueAsNumber]));
        const result = visitsForLease(amounts);
        output.textContent = result
          ? `전체 고정비를 충당하려면 월 ${result.monthlyVisits.toLocaleString('ko-KR')}회, 하루 평균 ${result.dailyVisits.toLocaleString('ko-KR')}회 방문이 필요합니다. 월세와 관리비만 충당하는 데는 월 ${result.occupancyVisits.toLocaleString('ko-KR')}회가 필요합니다.`
          : '월세부터 월 진료일까지 다섯 값을 입력하면 필요한 방문 수를 계산합니다. 진료일은 1~31일, 공헌이익은 0원 초과로 입력하세요.';
        const capacity = capacityInput.value === '' && !capacityInput.validity.badInput ? null : capacityInput.valueAsNumber;
        capacityResult.textContent = capacityComparison(result?.dailyVisits, capacity);
      };
      root.addEventListener('input',this.updateResult);
      this.setCandidate(this.candidateId, this.candidateName);
      this.updateResult();
    }
  });
}

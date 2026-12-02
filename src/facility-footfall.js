import {isFieldFacility, validCoordinate} from './clinic-notebook.js';
import {nearestObservedStation, trafficCoverage, trafficVolume} from './opening-guide/station-ridership.js';
import {helpLink} from './opening-guide/help-links.js';
import {footfallReviewDate} from './footfall-reviews.js';
import {describeSalesYear, wonInTenMillions} from './clinic-sales-display.js';
import './frontage-observation.js';
import './facility-footfall.css';

const number = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:2});
const salesIndustries = {clinic:'일반의원', koreanClinic:'한의원'};

function sourceLink(src, label) {
  const link = document.createElement('a');
  link.href = src;
  link.textContent = label + ' ↗';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

class FacilityFootfall extends HTMLElement {
  connectedCallback() {
    if (!this.rail) {
      this.setAttribute('role', 'group');
      this.innerHTML = `
        <section class="provider-fact" data-staff><details><summary>
            <small>심평원 신고 의료인력 · 매출 확인</small><strong data-staff-value></strong>
            <span class="provider-market-summary" data-industry-summary hidden><span data-sales-label></span><b data-sales-value></b><span data-sales-context></span><span data-sales-hint></span></span>
            <span class="provider-unknowns"><span>원장 수 <b>자료 없음</b></span><span>기관 신고매출 <b>공개 자료 없음</b></span></span>
          </summary><div class="provider-fact-body">
            <section data-market-sales hidden><h4></h4><dl class="provider-sales-years"></dl><p></p><div data-sales-source></div></section>
            <section data-gg-market-sales hidden><h4></h4><dl class="provider-sales-years"></dl><p></p>
              <a href="https://www.data.go.kr/data/15106677/openapi.do" target="_blank" rel="noopener noreferrer">경기도 업종별 분기 추정매출 ↗</a>
              <a href="https://sbiz.gmr.or.kr/map/trdArea.do" target="_blank" rel="noopener noreferrer">경기도 공식 상권지도 ↗</a>
            </section>
            <p data-staff-period></p>
            <p>신고 인력은 해당 면허의 일반의·인턴·레지던트·전문의 수를 합한 값입니다. 대표·공동원장 직위, 요일별 근무표는 자료에서 확인되지 않습니다.</p>
            <a href="https://www.data.go.kr/data/15051059/fileData.do" target="_blank" rel="noopener noreferrer">심평원 기관 원자료 ↗</a>
            <h4>이 기관의 매출을 확인하려면</h4>
            <p>개인 원장의 소득세는 비용과 공제 등에 따라 달라져 납부액만으로 매출을 계산할 수 없습니다. 건강보험 요양급여비용에는 비급여 진료 수입이 빠집니다.</p>
            <p>양수를 검토할 때는 운영자에게 같은 사업장·기간의 신고 수입 증빙과 월별 진료수입·환불 집계를 요청하세요.</p>
            <a data-revenue-guide href="./opening-guide/help/?guide=revenue" target="_blank" rel="noopener noreferrer">매출 증빙과 대조 방법 ↗</a>
            <a href="https://law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1018488795" target="_blank" rel="noopener noreferrer">국세기본법 제81조의13 ↗</a>
          </div></details></section>
        <section class="provider-fact" data-area><details><summary>
          <small data-area-label>유동인구</small><strong data-area-value></strong><span class="provider-period" data-area-period></span>
        </summary><div class="provider-fact-body"><p></p><ul></ul><div data-sources></div></div></details></section>
        <section class="provider-fact" data-rail><details><summary>
          <small>주변 역 승하차 참고</small><strong data-rail-value></strong><span class="provider-period" data-rail-distance></span>
        </summary><div class="provider-fact-body"><p></p><div data-sources></div></div></details></section>
        <frontage-observation></frontage-observation>`;
      this.area = this.querySelector('[data-area]');
      this.rail = this.querySelector('[data-rail]');
      this.staff = this.querySelector('[data-staff]');
      this.frontage = this.querySelector('frontage-observation');
    }
    this.update();
  }

  disconnectedCallback() {
    this.key = undefined;
  }

  set facility(value) {
    this.place = value;
    if (this.isConnected && this.rail) this.update();
  }

  update() {
    const row = this.place;
    const eligible = isFieldFacility(row) && row.kind !== 'pharmacy' && validCoordinate(row.coordinate);
    this.hidden = !eligible;
    const guideFrom = this.getAttribute('guide-from');
    if (eligible && guideFrom) {
      const selection = Object.fromEntries(new URLSearchParams(location.search));
      this.querySelector('[data-revenue-guide]').href = helpLink('revenue', selection, guideFrom);
    }
    const key = eligible ? JSON.stringify([row.id, row.name, row.kind, row.coordinate, row.adminCode]) : null;
    if (this.key === key) return;
    this.key = key;
    this.frontage.facility = eligible ? row : null;
    if (!eligible) return;
    this.setAttribute('aria-label', row.name + '의 의료인력·매출·유동인구·현장 기록');
    this.staff.querySelector('details').open = false;
    this.staff.querySelector('[data-staff-value]').textContent = '자료 확인 중';
    this.staff.querySelector('[data-staff-period]').textContent = '';
    this.showStaff(row, key);
    for (const section of [this.area, this.rail]) {
      const details = section.querySelector('details');
      details.open = false;
      section.querySelector('strong').textContent = '자료 확인 중';
      section.querySelector('.provider-period').textContent = '';
      details.querySelector('p').textContent = '';
      details.querySelector('[data-sources]').replaceChildren();
    }
    this.area.querySelector('small').textContent = '유동인구';
    this.area.querySelector('ul').replaceChildren();
    this.querySelector('[data-market-sales]').hidden = true;
    this.querySelector('[data-gg-market-sales]').hidden = true;
    for (const list of this.querySelectorAll('.provider-sales-years')) list.replaceChildren();
    this.showSalesSummary(salesIndustries[row.kind], '조회 중');
    this.showArea(row, key);
    this.showRail(row.coordinate, key);
  }

  showSalesSummary(industry, value, context = '', estimated = false, hint = '') {
    const summary = this.querySelector('[data-industry-summary]');
    summary.hidden = !industry;
    summary.classList.toggle('has-estimate', estimated);
    summary.querySelector('[data-sales-label]').textContent = industry ? '상권 월평균 추정매출 · '+industry+' 업종 전체' : '';
    summary.querySelector('[data-sales-value]').textContent = industry ? value : '';
    summary.querySelector('[data-sales-context]').textContent = context;
    summary.querySelector('[data-sales-hint]').textContent = hint;
  }

  showSalesYears(panel, market, scope, inWon) {
    const {latest, previous} = market.annual;
    const current = describeSalesYear(latest.year, latest, inWon);
    const prior = describeSalesYear(latest.year-1, previous, inWon);
    const period = [current.label, current.coverage].filter(Boolean).join(' · ');
    this.showSalesSummary(market.industry, current.value, scope+' · '+period, current.measured,
      prior.measured ? (latest.year-1)+'년 월평균 보기' : '연도별 자료 보기');

    const list = panel.querySelector('.provider-sales-years');
    list.replaceChildren();
    for (const row of [current, prior]) {
      const heading = document.createElement('dt');
      const value = document.createElement('dd');
      heading.textContent = row.label;
      value.textContent = row.value;
      if (row.coverage) {
        const coverage = document.createElement('small');
        coverage.textContent = row.coverage;
        heading.append(coverage);
      }
      list.append(heading, value);
    }
  }

  async showStaff(row, key) {
    const value=this.staff.querySelector('[data-staff-value]');
    try {
      const {providerStaffing} = await import('./clinic-staffing.js');
      if (key !== this.key) return;
      const report=providerStaffing(row);
      value.textContent = report
        ? report.rows.map(r=>r.label+' '+(r.count==null?'미확인':number.format(r.count)+'명')).join(' · ')
        : '이 기관의 신고 인력 자료 미확인';
      if(report)this.staff.querySelector('[data-staff-period]').textContent='심평원 기관 자료 기준 '+report.asOf;
    } catch {
      if (this.key===key) value.textContent='의료인력 자료를 불러오지 못했습니다.';
    }
  }

  async showRail(coordinate, key) {
    const value = this.rail.querySelector('strong');
    try {
      const {default:data} = await import('./opening-guide/station-traffic.json');
      if (this.key !== key) return;
      const station = nearestObservedStation(coordinate, data);
      if (!station) {
        value.textContent = '직선 1km 안에 승하차 자료가 있는 역 없음';
        this.rail.querySelector('p').textContent = '후보지 자료에 수록된 역의 대표 좌표와 이 기관의 좌표를 비교했습니다. 집계 기간 '+data.period+'.';
        return;
      }
      value.textContent = station.name + ' · ' + trafficVolume(station);
      this.rail.querySelector('[data-rail-distance]').textContent='기관에서 직선 '+number.format(Math.round(station.meters))+'m';
      const details = this.rail.querySelector('details');
      details.querySelector('p').textContent = trafficCoverage(station) + '. 기관에서 직선 1km 안에 있는 집계 역 중 가장 가까운 역의 이용 건수입니다.';
      details.querySelector('[data-sources]').replaceChildren(...station.sources.map(s => sourceLink(s.url, s.label)));
    } catch {
      if (this.key === key) value.textContent = '역 승하차 자료를 불러오지 못했습니다.';
    }
  }

  async showArea(row, key) {
    const value = this.area.querySelector('strong');
    let trade = null;
    let tradeFailed = false;
    const industry = salesIndustries[row.kind];
    const [lon, lat] = row.coordinate;
    // The Seoul trade-area index is only needed for facilities in its bounding box.
    if (lon >= 126.75 && lon <= 127.2 && lat >= 37.41 && lat <= 37.72) {
      try {
        const {providerPedestrianContext} = await import('./clinic-trade-footfall.js');
        trade = providerPedestrianContext(row.coordinate, row.kind);
      } catch {
        tradeFailed = true;
      }
    }
    if (this.key !== key) return;
    if (industry && trade) {
      const panel=this.querySelector('[data-market-sales]');
      const sales=trade.industrySales;
      const scope = trade.areaName+' '+trade.areaType;
      if (sales?.annual) this.showSalesYears(panel, sales, scope, true);
      else this.showSalesSummary(industry, '해당 업종 자료 없음', scope);
      panel.querySelector('h4').textContent=scope+' · '+industry+' 업종 월평균';
      panel.querySelector('p').textContent=sales
        ? '공개된 분기 매출의 합계를 집계 개월 수로 나누고 천만원 미만을 내림했습니다.'
          +(Number.isFinite(sales.won) ? ' '+sales.period+' 합계 '+wonInTenMillions(sales.won)+'.' : '')
        : '서울시 자료에 이 상권과 업종에 일치하는 매출이 수록되지 않았습니다.';
      panel.querySelector('[data-sales-source]').replaceChildren(sourceLink(sales?.url || 'https://data.seoul.go.kr/dataList/OA-15572/S/1/datasetView.do','서울시 상권별 업종 추정매출'));
      panel.hidden=false;
    }
    let area = trade;
    let adminFailed = false;
    if (!trade) {
      try {
        const {providerAdminContext} = await import('./clinic-admin-footfall.js');
        area = providerAdminContext(row.coordinate, row.adminCode);
      } catch {
        adminFailed = true;
      }
      if (this.key !== key) return;
      if (industry && lon >= 126.3 && lon <= 127.9 && lat >= 36.8 && lat <= 38.3) {
        const inProvince = row.address?.startsWith('경기도 ') || area?.sourceUrl === 'https://www.data.go.kr/data/15151641/fileData.do';
        this.showGyeonggiSales(row, key, inProvince, industry, tradeFailed);
      } else if (industry) {
        this.showSalesSummary(industry, '이 위치의 상권 자료 없음', '서울·경기 일부 상권 제공');
      }
    }
    try {
      if (!area) {
        value.textContent = adminFailed ? '주변 유동인구 자료를 불러오지 못했습니다.'
          : tradeFailed ? '상권 자료를 불러오지 못했고, 연결된 지역 통계가 없습니다.'
          : '이 위치에 연결된 상권·지역 유동 자료 없음';
        this.area.querySelector('p').textContent = '기관 좌표에 연결되는 공개 상권·행정구역 통계가 있어야 집계값을 표시할 수 있습니다.';
        return;
      }
      const scope = trade ? '상권 전체' : area.scopeLabel;
      const repeated = area.granularity === 'repeated-district';
      const volume = Number.isFinite(area.total) ? number.format(area.total) + area.unit : '시간대별 추정치';
      this.area.querySelector('small').textContent = '유동인구 · ' + (repeated ? '지역 자료' : scope);
      const checked=footfallReviewDate(area.sourceUrl,area.period);
      this.area.querySelector('[data-area-period]').textContent='집계 '+area.period+' · '+(checked?'자료 확인 '+checked:'자료 확인일 미기록');
      value.textContent = repeated ? (area.adminName?.split(' ').at(-1) || '해당 동') + ' 개별 유동인구 미확인'
        : [area.areaName, area.areaType, volume].filter(Boolean).join(' · ');
      const details = this.area.querySelector('details');
      details.querySelector('p').textContent = [repeated ? area.areaName + ' · ' + scope + ' · ' + volume + '.' : area.period + ' · ' + scope + '.',
        tradeFailed ? '상권 자료를 불러오지 못해 지역 통계를 표시합니다.' : '',
        trade ? '분기별로 공표한 상권 전체 추정치입니다. 이 자료로 일평균 보행자 수나 이 의료기관 방문자 수를 알 수 없습니다.'
          : area.note,
        trade?.boundaryPublished ? '공개 경계(' + trade.boundaryPublished + ' 게시) 기준이며, 경계 부근은 현재 상권과 다를 수 있습니다.' : ''].filter(Boolean).join(' ');
      details.querySelector('ul').replaceChildren(...(area.bands || []).map(band => {
        const li = document.createElement('li');
        li.textContent = band.label + ' · ' + number.format(band.value) + '명';
        return li;
      }));
      const links = [sourceLink(area.sourceUrl, area.sourceName || '공식 원자료')];
      if (trade?.boundaryUrl) links.push(sourceLink(trade.boundaryUrl, '서울시 상권 경계'));
      if (!trade && area.sourceUrl === 'https://www.data.go.kr/data/15151641/fileData.do') {
        links.push(sourceLink('https://sbiz.gmr.or.kr/map/trdArea.do', '경기 상권지도에서 길단위 보기'));
      }
      details.querySelector('[data-sources]').replaceChildren(...links);
    } catch {
      if (this.key === key) value.textContent = '주변 유동인구 자료를 불러오지 못했습니다.';
    }
  }

  async showGyeonggiSales(row, key, inProvince, industry, tradeFailed) {
    const panel = this.querySelector('[data-gg-market-sales]');
    const details = panel.querySelector('p');
    panel.querySelector('h4').textContent='경기 상권 전체 · '+industry+' 업종 월평균';
    try {
      const {gyeonggiClinicMarket} = await import('./gg-clinic-sales.js');
      if (this.key !== key) return;
      const market = gyeonggiClinicMarket(row);
      if (market?.annual) {
        const scope = market.name+' '+market.type;
        this.showSalesYears(panel, market, scope, false);
        panel.querySelector('h4').textContent=scope+' · '+industry+' 업종 월평균';
      } else {
        this.showSalesSummary(industry, tradeFailed && !inProvince ? '상권 자료 조회 실패' : '이 위치의 업종 자료 없음',
          '상권 경계와 업종이 모두 연결된 곳만 표시');
        if (!inProvince) return;
      }
      details.textContent = market
        ? '공개된 분기 매출 합계를 집계 개월 수로 나눈 값입니다. 경기 원자료에는 금액 단위가 적혀 있지 않습니다.'
          +(Number.isFinite(market.amount) ? ' '+market.period+' 합계 '+number.format(market.amount)+' (단위 미기재) · 추정 거래 '+number.format(market.transactions)+'건.' : '')
        : '공식 경계 안에 위치하고 상권과 업종 매출 행이 하나로 확인되는 곳에서만 금액을 표시합니다. 매출 미확인은 0원을 뜻하지 않습니다.';
      panel.hidden = false;
    } catch {
      if (this.key !== key) return;
      this.showSalesSummary(industry, '상권 자료 조회 실패');
      if (!inProvince) return;
      details.textContent = '경기 상권 매출 자료를 불러오지 못했습니다. 경기도 공식 상권지도에서 확인하세요.';
      panel.hidden = false;
    }
  }
}

customElements.define('facility-footfall', FacilityFootfall);

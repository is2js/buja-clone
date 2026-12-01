import {isFieldFacility, validCoordinate} from './clinic-notebook.js';
import {nearestObservedStation, trafficCoverage, trafficVolume} from './opening-guide/station-ridership.js';
import './frontage-observation.js';
import './facility-footfall.css';

const number = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:2});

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
        <section data-staff><small>심평원 신고 의료인력</small><strong></strong>
          <details><summary>원장 수와 신고매출 확인 범위</summary>
            <p>신고 인력은 해당 면허의 일반의·인턴·레지던트·전문의 수를 합한 값입니다. 대표·공동원장 직위, 요일별 근무표는 자료에서 확인되지 않습니다.</p>
            <a href="https://www.data.go.kr/data/15051059/fileData.do" target="_blank" rel="noopener noreferrer">심평원 기관 원자료 ↗</a>
            <p>개별 기관 세무 신고매출 · 공개 확인 자료 없음. 기관별 과세정보의 제공은 법률상 제한됩니다. 건강보험 청구액·상권 추정매출을 이 기관의 매출로 환산하지 않습니다.</p>
            <a href="https://law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1018488795" target="_blank" rel="noopener noreferrer">국세기본법 제81조의13 ↗</a>
          </details>
        </section>
        <frontage-observation></frontage-observation>
        <section data-area>
          <small data-area-label>상권 유동인구</small><strong data-area-value></strong>
          <details hidden><summary>집계 범위와 출처</summary><p></p><ul></ul><div></div></details>
        </section>
        <section data-market-sales hidden><small>상권 전체 · 한의원 업종 추정매출</small><strong></strong><p>서울시가 상권 내 한의원 업종 전체에 대해 공표한 추정액입니다. 개별 기관 신고액과 구분하며 점수 산식에서 제외합니다.</p><div></div></section>
        <section data-gg-market-sales hidden><small>경기 상권 · 한의원 업종 추정매출</small><strong></strong>
          <details><summary>금액·건수의 의미와 출처</summary><p></p>
            <a href="https://www.data.go.kr/data/15106677/openapi.do" target="_blank" rel="noopener noreferrer">경기도 업종별 분기 추정매출 ↗</a>
            <a href="https://sbiz.gmr.or.kr/map/trdArea.do" target="_blank" rel="noopener noreferrer">경기도 공식 상권지도 ↗</a>
          </details>
        </section>
        <section data-rail>
          <small>주변 역 승하차 참고</small><strong data-rail-value></strong>
          <details hidden><summary>역 이용량 근거</summary><p></p><div></div></details>
        </section>`;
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
    const key = eligible ? JSON.stringify([row.id, row.name, row.kind, row.coordinate, row.adminCode]) : null;
    if (this.key === key) return;
    this.key = key;
    this.frontage.facility = eligible ? row : null;
    if (!eligible) return;
    this.setAttribute('aria-label', row.name + '의 의료인력·유동인구·현장 기록');
    this.staff.querySelector('details').open = false;
    this.staff.querySelector('strong').textContent = '자료 확인 중';
    this.showStaff(row, key);
    for (const section of [this.area, this.rail]) {
      const details = section.querySelector('details');
      details.open = false;
      details.hidden = true;
      section.querySelector('strong').textContent = '자료 확인 중';
    }
    this.area.querySelector('small').textContent = '상권 유동인구';
    this.querySelector('[data-market-sales]').hidden = true;
    this.querySelector('[data-gg-market-sales]').hidden = true;
    this.querySelector('[data-gg-market-sales] details').open = false;
    this.showArea(row, key);
    this.showRail(row.coordinate, key);
  }

  async showStaff(row, key) {
    const value=this.staff.querySelector('strong');
    try {
      const {providerStaffing} = await import('./clinic-staffing.js');
      if (key !== this.key) return;
      const report=providerStaffing(row);
      value.textContent = report
        ? report.rows.map(r=>r.label+' '+(r.count==null?'미확인':number.format(r.count)+'명')).join(' · ')+' · '+report.asOf
        : '이 기관의 신고 인력 자료 미확인';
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
        return;
      }
      value.textContent = station.name + ' · 직선 ' + number.format(Math.round(station.meters)) + 'm · ' + trafficVolume(station);
      const details = this.rail.querySelector('details');
      details.querySelector('p').textContent = trafficCoverage(station) + '. 기관에서 직선 1km 안에 있는 집계 역 중 가장 가까운 역의 이용 건수입니다.';
      details.querySelector('div').replaceChildren(...station.sources.map(s => sourceLink(s.url, s.label)));
      details.hidden = false;
    } catch {
      if (this.key === key) value.textContent = '역 승하차 자료를 불러오지 못했습니다.';
    }
  }

  async showArea(row, key) {
    const value = this.area.querySelector('strong');
    let trade = null;
    let tradeFailed = false;
    const [lon, lat] = row.coordinate;
    // The Seoul trade-area index is only needed for facilities in its bounding box.
    if (lon >= 126.75 && lon <= 127.2 && lat >= 37.41 && lat <= 37.72) {
      try {
        const {providerPedestrianContext} = await import('./clinic-trade-footfall.js');
        trade = providerPedestrianContext(row.coordinate);
      } catch {
        tradeFailed = true;
      }
    }
    if (this.key !== key) return;
    if (row.kind === 'koreanClinic' && trade?.koreanClinicSales) {
      const panel=this.querySelector('[data-market-sales]');
      const {won,period,url}=trade.koreanClinicSales;
      panel.querySelector('strong').textContent = trade.areaName + ' ' + trade.areaType + ' · ' + period + ' · ' + number.format(won) + '원';
      panel.querySelector('div').replaceChildren(sourceLink(url,'서울시 상권별 업종 추정매출'));
      panel.hidden=false;
    }
    try {
      let area = trade;
      if (!trade) {
        const {providerAdminContext} = await import('./clinic-admin-footfall.js');
        area = providerAdminContext(row.coordinate, row.adminCode);
        if (this.key !== key) return;
      }
      if (!trade && row.kind === 'koreanClinic' && lon >= 126.3 && lon <= 127.9 && lat >= 36.8 && lat <= 38.3) {
        const inProvince = row.address?.startsWith('경기도 ') || area?.sourceUrl === 'https://www.data.go.kr/data/15151641/fileData.do';
        this.showGyeonggiSales(row, key, inProvince);
      }
      if (!area) {
        value.textContent = tradeFailed ? '상권 자료를 불러오지 못했고, 연결된 지역 통계가 없습니다.'
          : '이 위치에 연결된 상권·지역 유동 자료 없음';
        return;
      }
      const scope = trade ? '상권 전체' : area.scopeLabel;
      const repeated = area.granularity === 'repeated-district';
      const volume = Number.isFinite(area.total) ? number.format(area.total) + area.unit : '시간대별 추정치';
      this.area.querySelector('small').textContent = '유동인구 · ' + (repeated ? '지역 자료' : scope) + ' · ' + area.period;
      value.textContent = repeated ? (area.adminName || '해당 동') + ' 개별 유동인구 미확인'
        : [area.areaName, area.areaType, volume].filter(Boolean).join(' · ');
      const details = this.area.querySelector('details');
      details.querySelector('summary').textContent = repeated ? '시군구 내 공통값과 출처' : '집계 범위와 출처';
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
      details.querySelector('div').replaceChildren(...links);
      details.hidden = false;
    } catch {
      if (this.key === key) value.textContent = '주변 유동인구 자료를 불러오지 못했습니다.';
    }
  }

  async showGyeonggiSales(row, key, inProvince) {
    const panel = this.querySelector('[data-gg-market-sales]');
    const details = panel.querySelector('p');
    try {
      const {gyeonggiClinicMarket} = await import('./gg-clinic-sales.js');
      if (this.key !== key) return;
      const market = gyeonggiClinicMarket(row);
      if (!market && !inProvince) return;
      panel.querySelector('strong').textContent = market
        ? market.name + ' ' + market.type + ' · ' + market.period + ' · ' + number.format(market.transactions) + '건'
        : '이 위치에 연결되는 한의원 업종 매출 미확인';
      details.textContent = market
        ? '분기 추정 매출금액 ' + number.format(market.amount) + ' (공개 CSV 원표기, 금액 단위 미기재). 해당 상권 한의원 업종의 모델 추정값입니다. 같은 상권의 기관에는 같은 값이 표시되며 개별 기관의 신고매출과 후보 점수에서는 제외합니다.'
        : '공식 경계 안에 위치하고 상권과 업종 매출 행이 하나로 확인되는 곳에서만 금액을 표시합니다. 매출 미확인은 0원을 뜻하지 않습니다.';
      panel.hidden = false;
    } catch {
      if (this.key !== key || !inProvince) return;
      panel.querySelector('strong').textContent = '경기 상권 매출 자료를 불러오지 못했습니다.';
      details.textContent = '경기도 공식 상권자료에서 지역·분기별 범위를 확인할 수 있습니다.';
      panel.hidden = false;
    }
  }
}

customElements.define('facility-footfall', FacilityFootfall);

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
        <frontage-observation></frontage-observation>
        <section data-area>
          <small data-area-label>상권 유동인구</small><strong data-area-value></strong>
          <details hidden><summary>집계 범위와 출처</summary><p></p><ul></ul><div></div></details>
        </section>
        <section data-rail>
          <small>주변 역 승하차 참고</small><strong data-rail-value></strong>
          <details hidden><summary>역 이용량 근거</summary><p></p><div></div></details>
        </section>`;
      this.area = this.querySelector('[data-area]');
      this.rail = this.querySelector('[data-rail]');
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
    const key = eligible ? JSON.stringify([row.name, row.kind, row.coordinate, row.adminCode]) : null;
    if (this.key === key) return;
    this.key = key;
    this.frontage.facility = eligible ? row : null;
    if (!eligible) return;
    this.setAttribute('aria-label', row.name + '의 주변 유동인구와 현장 기록');
    for (const section of [this.area, this.rail]) {
      const details = section.querySelector('details');
      details.open = false;
      details.hidden = true;
      section.querySelector('strong').textContent = '자료 확인 중';
    }
    this.area.querySelector('small').textContent = '상권 유동인구';
    this.showArea(row, key);
    this.showRail(row.coordinate, key);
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
    try {
      let area = trade;
      if (!trade) {
        const {providerAdminContext} = await import('./clinic-admin-footfall.js');
        area = providerAdminContext(row.coordinate, row.adminCode);
        if (this.key !== key) return;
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
}

customElements.define('facility-footfall', FacilityFootfall);

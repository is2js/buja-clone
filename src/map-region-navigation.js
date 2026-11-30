import { hasComparablePrice } from './map-metrics.js';

// Use only direct observations for the selected dong. A missing price does not
// tell us whether commercial trades, businesses or building footprints exist.
export function summarizeDongMetrics(region, publicView = false) {
  if (!region || !['dong', 'legal'].includes(region.kind)) return '';
  const facts = [];
  if (!publicView && Number.isFinite(region.transactions)) {
    const period = region.period || region.asOf;
    facts.push(`${period ? period + ' ' : ''}아파트 매매 ${region.transactions.toLocaleString('ko-KR')}건`);
    if (hasComparablePrice(region)) facts.push(`3.3㎡당 중앙값 ${Number(region.price).toLocaleString('ko-KR')}만원`);
  } else if (!publicView && Number.isFinite(region.commercial?.transactions)) {
    const commercial = region.commercial;
    const period = commercial.period || commercial.asOf;
    facts.push(`${period ? period + ' ' : ''}상업·업무용 매매 ${commercial.transactions.toLocaleString('ko-KR')}건`);
  }
  if (facts.length < 2 && Number.isFinite(region.businesses?.count)) {
    const business = region.businesses;
    facts.push(`상권 업소 ${business.count.toLocaleString('ko-KR')}곳${business.asOf ? ' (' + business.asOf + ')' : ''}`);
  }
  if (facts.length) return facts.join(' · ');
  if (publicView) return '공개판에는 이 동의 시세·부분 점수가 없습니다.';
  if (region.kind === 'dong') return '아파트 거래는 법정동 기준으로 집계합니다.';
  return '이 동에 연결된 거래·상권 통계가 아직 없습니다.';
}

// A native list beside the map provides the same drill-down when a small or
// missing polygon is hard to point to. Keep its scope tied to region selection.
export function createMapRegionNavigation() {
  return {
    regionNavigation: {trail:'', choices:[], parentName:'', hint:'', notice:''},

    describeMapNavigation() {
      const province = this.areaName;
      const city = this.area === '41' && this.selectedCity ? this.currentCity : null;
      const district = this.data.regions?.[this.selectedGu];
      const dong = this.selectedDong ? this.mapSelectedRegion : null;
      const nestedDistrict = city && city.districts.length > 1;
      const districtName = nestedDistrict && district?.name.startsWith(city.name)
        ? district.name.slice(city.name.length).trim() : district?.name;
      const trail = [province, city?.name, districtName === city?.name ? null : districtName, dong?.name].filter(Boolean).join(' › ');
      const parentName = dong ? district?.name : district && nestedDistrict ? city.name : city || district ? province : '';
      const dongType = this.boundaryMode === 'legal' ? '법정 읍·면·동' : '행정 읍·면·동';
      let rows, level, noun;
      if (district) {
        level = 'dong'; noun = dongType; rows = this.focusDongs;
      } else if (city) {
        level = 'district'; noun = '구'; rows = city.districts;
      } else if (this.area === '41') {
        level = 'city'; noun = '시·군'; rows = this.gyeonggiCities;
      } else {
        level = 'district'; noun = '시·군·구'; rows = this.gyeonggiDistricts;
      }
      const choices = rows.map(region => ({
        code:region.code,
        name:level === 'district' && city && region.name.startsWith(city.name)
          ? region.name.slice(city.name.length).trim() : region.name,
      }));
      const hint = dong
        ? `${dongType} 선택됨${this.mapSelectionHasScore ? '' : this.isPublicPreview ? ' · 공개판 점수 미제공' : ' · 점수 자료 없음'}`
        : choices.length ? `${noun} ${choices.length}곳 · ${this.mapDisplay === '2d' ? '지도 또는 목록에서 선택' : '목록에서 선택'}` : `${noun} 목록 없음`;
      let notice = '';
      if (this.boundaryMode === 'legal') {
        notice = this.legalLoadError || this.legalWarning || '';
        if (!notice && district && !dong && rows.some(region => !region.path)) {
          notice = '경계가 없는 지역도 목록에서 선택할 수 있어요.';
        }
      }
      return {trail, parentName, level, choices, hint, notice, pickerLabel:`${dong ? district?.name : trail} ${noun} 선택`};
    },

    chooseMapRegionChoice(select) {
      const code = select.value;
      select.selectedIndex = 0;
      if (!code) return;
      if (this.regionNavigation.level === 'city') {
        const city = this.gyeonggiCities.find(item => item.code === code);
        if (city) this.selectCity(city);
      } else {
        const region = this.data.regions?.[code] || this.data.legalByCode?.[code];
        if (region) this.selectMapRegion(region);
      }
    },

    goToMapParent(trigger) {
      this.query = '';
      this.clearCategoryDetails();
      this.selectedGtx = null;
      if (this.selectedDong) this.focusGu(this.selectedGu);
      else if (this.selectedGu && this.area === '41' && this.currentCity?.districts.length > 1) this.backToDistrictList();
      else this.resetMap();
      if (trigger) this.$nextTick(() => {
        if (!trigger.getClientRects().length) this.$refs.mapChoiceList?.focus({preventScroll:true});
      });
    },
  };
}

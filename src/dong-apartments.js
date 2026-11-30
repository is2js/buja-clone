import { getApartmentArea, getSeoulApartments, getHanamApartments, getLocalApartments } from './apartment-data.js';
import { createDongBoundary } from './dong-boundary.js';

// A legal 읍/면 code ends in 00; a parcel in a subordinate 리 retains its two 리 digits.
function matchesLegalAddress(record, region) {
  const code = region.sourceCode, supplied = record.sourceLegalCode;
  if (region.kind !== 'legal' || !/^\d{10}$/.test(code) || !/^\d{10}$/.test(supplied)) return false;
  const sameTown = /[읍면]$/.test(region.name) && code.endsWith('00') && supplied.slice(0,8) === code.slice(0,8);
  return (supplied === code || sameTown) && (record.address || '').split(/\s+/).includes(region.name);
}

// Only a published cross-source ID can merge rows. Distinct co-located buildings
// and unlinked lists retain their original source IDs.
export function matchDongApartments(region, boundary, national, locations) {
  const records = new Map();
  for (const record of national?.items || []) {
    if (record.area !== region.area || !matchesLegalAddress(record, region)) continue;
    records.set(record.id, {...record, coordinate:null, locationVerified:false, source:national.source?.label,
      sourceUrl:national.source?.basicUrl, asOf:national.source?.asOf, matchLabel:'법정동 주소 일치 · 위치 미확인'});
  }
  for (const point of locations) {
    if (point.sample || point.area !== region.area || point.locationVerified !== true ||
        !Array.isArray(point.coordinate) || point.coordinate.length !== 2 || !point.coordinate.every(Number.isFinite) ||
        !boundary?.contains(point.coordinate)) continue;
    const linked = point.nationalId && records.get(point.nationalId);
    if (linked && !linked.locationVerified) {
      records.set(linked.id, {...linked, coordinate:point.coordinate, locationVerified:true, locationSource:point.locationSource,
        locationSourceUrl:point.locationSourceUrl, locationAsOf:point.locationAsOf, locationQuality:point.locationQuality,
        complexType:point.complexType, duplicateCoordinate:point.duplicateCoordinate, matchLabel:'주소 일치 · 경계 안 대표 좌표'});
    } else {
      records.set(point.id, {...point, source:point.locationSource, sourceUrl:point.locationSourceUrl,
        asOf:point.locationAsOf, matchLabel:'경계 안 대표 좌표'});
    }
  }
  return [...records.values()].sort((a,b) => Number(b.locationVerified) - Number(a.locationVerified) ||
    a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id));
}

// Official coordinate snapshots cover these city/district jurisdictions.
function positionSource(region) {
  if (region.area === '11') return 'seoul';
  return ({'41450':'hanam', '27290':'dalseo', '12330':'gwangsan'})[region.guCode];
}

function loadPositions(source) {
  if (source === 'seoul') return getSeoulApartments();
  if (source === 'hanam') return getHanamApartments();
  return getLocalApartments(source);
}

function listState(code = '', status = 'idle') {
  return {code, status, items:[], locatedCount:0, notice:''};
}

export function createDongApartments({loadArea=getApartmentArea, loadLocations=loadPositions, getBoundary=createDongBoundary} = {}) {
  let revision = 0;
  return {
    dongApartments:listState(),
    async refreshDongApartments() {
      const request = ++revision, code = this.selectedDong, region = this.mapSelectedRegion;
      if (!code || region?.code !== code || this.mapDataMode !== 'real' || this.mapDisplay !== '2d' || this.tab !== 'map') {
        if (this.dongApartments.status !== 'idle') this.dongApartments = listState();
        return;
      }
      this.dongApartments = listState(code, 'loading');
      const boundary = getBoundary(region, this.data.geo);
      const source = positionSource(region);
      const legal = region.kind === 'legal';
      const useCoordinates = Boolean(source && boundary);
      const locate = async () => {
        if (!useCoordinates) return [];
        const existing = (this.data.actualApartments || []).filter(point => point.id.startsWith(source + ':'));
        if (existing.length) return existing;
        const snapshot = await loadLocations(source);
        if (!Array.isArray(snapshot?.items)) throw new Error('공동주택 좌표 자료를 읽을 수 없습니다.');
        return snapshot.items;
      };
      const [areaResult, pointResult] = await Promise.allSettled([
        legal ? loadArea(region.area).then(snapshot => {
          if (!Array.isArray(snapshot?.items)) throw new Error('공동주택 주소 자료를 읽을 수 없습니다.');
          return snapshot;
        }) : null,
        locate(),
      ]);
      if (request !== revision || this.selectedDong !== code || this.mapDataMode !== 'real' || this.mapDisplay !== '2d' || this.tab !== 'map') return;
      const items = matchDongApartments(region, boundary, areaResult.value, pointResult.value || []);
      const locatedCount = items.filter(item => item.locationVerified).length;
      const failures = [];
      if (areaResult.status === 'rejected') failures.push('단지 주소');
      if (pointResult.status === 'rejected') failures.push('대표 좌표');
      let status = 'ready', notice = '';
      if (failures.length) {
        status = failures.length === Number(legal) + Number(useCoordinates) ? 'error' : 'partial';
        notice = failures.join('·') + ' 자료를 불러오지 못했어요.';
      } else if (!items.length) {
        if (legal) notice = '이 법정동 주소나 경계 안 대표 좌표와 일치하는 공동주택 자료가 없어요.';
        else if (!boundary) notice = '행정동 경계가 없어 단지 위치를 확인할 수 없어요.';
        else notice = useCoordinates ? '이 행정동 경계 안에 확인된 공동주택 대표 좌표가 없어요.' : '이 지역은 행정동별 단지 대표 좌표를 아직 제공하지 않아요.';
      } else if (locatedCount < items.length) {
        notice = '대표 좌표가 확인되지 않은 단지는 목록에서 주소와 단지 정보를 볼 수 있어요.';
      }
      this.dongApartments = {code, status, items, locatedCount, notice};
    },
    openDongApartment(item) {
      if (this.mapDataMode !== 'real' || this.mapDisplay !== '2d' || this.tab !== 'map' || this.dongApartments.code !== this.selectedDong) return;
      const record = this.dongApartments.items.find(row => row.id === item?.id);
      if (!record) return;
      this.selectedRegion = null;
      this.selectedGtx = null;
      this.selectedApartmentGroup = null;
      this.selectedApartment = record;
    },
  };
}

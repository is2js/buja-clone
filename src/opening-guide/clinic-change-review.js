import {clinicReportAsOf,dateInClinicReport} from '../clinic-report-period.js';
import {radiusLabel} from './radii.js';

// Count registration events, not the difference between two operating directories.
export function clinicChangeReview(site, practice, radius, asOf=clinicReportAsOf) {
  const heading = practice === 'korean' ? '직접 경쟁 · 한의원 개설·폐업' : '인접 경쟁 · 한의원 개설·폐업';
  const context = practice === 'korean' ? '' : '정형·통증 의원의 폐업 이력은 집계되지 않았습니다.';
  const area = radiusLabel(radius);
  const period = asOf ? asOf.slice(0,4)+'-01-01 ~ '+asOf+' 조사분' : '조사일 미확인';
  const base = {heading,context,period,coverage:site.closureCoverage || '',area};
  if (!Array.isArray(site.listedFacilities) || !Array.isArray(site.closedFacilities) ||
      !dateInClinicReport(site.licenceObservedThrough,asOf)) {
    return {...base,opened:null,closed:null,openedAndClosed:null,summary:area+' · 같은 해 개설·폐업 자료 미확인',
      guidance:'관할 보건소의 인허가일과 폐업일을 확인한 뒤 비교하세요.'};
  }
  const inRing = row => {
    const distance=row.exactMeters ?? row.meters;
    return row.kind==='koreanClinic' && Number.isFinite(distance) && distance>=0 && distance<=radius;
  };
  const openingIds=new Set(), closureIds=new Set(), sameYearIds=new Set();
  function addOpening(row) {
    // matchedId links the permit to its quarterly registration; the date distinguishes a new licence.
    openingIds.add([row.matchedId || row.replacesId || row.id,row.openedOn].join('/'));
  }
  for (const row of site.listedFacilities) {
    if (inRing(row) && !row.closedOn && dateInClinicReport(row.openedOn,asOf)) addOpening(row);
  }
  for (const row of site.closedFacilities) {
    if (!inRing(row) || !dateInClinicReport(row.closedOn,asOf)) continue;
    const closureId=[row.id,row.closedOn].join('/');
    closureIds.add(closureId);
    if (dateInClinicReport(row.openedOn,asOf) && row.openedOn<=row.closedOn) {
      addOpening(row);
      sameYearIds.add(closureId);
    }
  }
  const opened=openingIds.size, closed=closureIds.size;
  let guidance='확인한 변동이 없습니다. 현장에서 간판과 운영시간을 확인하고 명부의 기준일과 대조하세요.';
  if (opened && closed) guidance='개설·폐업 주소와 층·호를 대조하세요. 같은 건물이면 중개사에게 이전·승계 여부, 실제 공실 기간과 새 임대 조건을 물어보세요.';
  else if (closed) guidance='폐업한 호실이 지금도 비었는지, 이전·승계가 있었는지 물어보세요. 월세·관리비와 환자의 주차·승강기 동선도 확인하세요.';
  else if (opened) guidance='새로 문을 연 한의원의 통증 진료와 야간·토요일 접수시간을 살펴보고, 후보 호실과 실제 환자 동선이 얼마나 겹치는지 걸어 보세요.';
  return {...base,opened,closed,openedAndClosed:sameYearIds.size,
    summary:area+' · 개설 '+opened+'건 · 폐업 '+closed+'건 확인',guidance};
}

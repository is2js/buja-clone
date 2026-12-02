import seoul from './opening-guide/seoul-clinic-events.json' with {type:'json'};
import gyeonggi from './opening-guide/clinic-license-events.json' with {type:'json'};
import roster from './opening-guide/clinic-roster-checks.json' with {type:'json'};

function isIsoDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value+'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0,10) === value;
}

// 조사일은 배포된 명부에서 정한다. 지자체 일괄 자료의 제공 종료일은 별도로 표시한다.
export const clinicReportAsOf = [seoul.asOf,gyeonggi.asOf,roster.checkedOn].filter(isIsoDay).sort().at(-1) ?? null;
export const clinicReportYear = clinicReportAsOf?.slice(0,4) ?? null;

export function dateInClinicReport(date, asOf=clinicReportAsOf) {
  return isIsoDay(asOf) && isIsoDay(date) && date.slice(0,4)===asOf.slice(0,4) && date<=asOf;
}

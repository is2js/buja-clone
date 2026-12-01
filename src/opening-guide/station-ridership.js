import {validCoordinate} from '../clinic-notebook.js';
import {distanceMeters} from '../walking.js';

const number = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:1});

export function stationTrafficFor(site, dataset) {
  const record = dataset.sites[site.id];
  const lines = record?.lines || [];
  const sourceIds = new Set(lines.map(line => line.sourceId));
  return {
    ...record, status:record?.status || (site.anchorType === 'bus' ? 'not-applicable' : 'unavailable'),
    period:dataset.period, lines, missingLines:record?.missingLines || [],
    sources:dataset.sources.filter(source => sourceIds.has(source.id)),
  };
}

export function trafficVolume(traffic) {
  if (traffic?.status === 'not-applicable') return '버스 정류장 후보 · 철도 지표 적용 외';
  if (!Number.isFinite(traffic?.dailyEvents) || traffic.dailyEvents < 0) return '역 승하차 집계 미확인';
  return '일평균 ' + number.format(traffic.dailyEvents) + '건' + (traffic.status === 'partial' ? ' · 일부 노선' : '');
}

export function trafficCoverage(traffic) {
  if (!traffic || traffic.status === 'not-applicable') return '';
  const lines = (traffic.lines || []).map(line => line.name).join('·');
  return [traffic.period, lines && '집계 '+lines,
    traffic.missingLines?.length && '미확인 '+traffic.missingLines.join('·')].filter(Boolean).join(' / ');
}

export function nearestObservedStation(coordinate, dataset) {
  if (!validCoordinate(coordinate)) return null;
  let nearest = null;
  for (const [id, row] of Object.entries(dataset.sites)) {
    if (!['available', 'partial'].includes(row.status) || !validCoordinate(row.coordinate) ||
        !Number.isFinite(row.dailyEvents) || row.dailyEvents < 0) continue;
    const meters = distanceMeters(coordinate, row.coordinate);
    if (meters <= 1000 && (!nearest || meters < nearest.meters)) {
      nearest = {...stationTrafficFor({id}, dataset), meters};
    }
  }
  return nearest;
}

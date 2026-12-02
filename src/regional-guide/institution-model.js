import {distanceMeters} from '../walking.js';

export function salesForKind(periods,kind) {
  return Object.entries(periods).sort(([a],[b])=>b.localeCompare(a)).flatMap(([year,report])=>{
    const observation=report.kinds[kind];
    if (!observation?.businesses || !Number.isFinite(observation.salesMillionWon)) return [];
    return [{year,url:report.url,...observation,monthly:observation.salesMillionWon*1_000_000/observation.businesses/12}];
  });
}

export function measureTrip(anchor,provider,walks) {
  const source=walks?.sites[anchor?.id];
  const coordinate=provider?.coordinate;
  if (!Array.isArray(anchor?.coordinate) || !Array.isArray(coordinate)) return {};
  const meters=distanceMeters(anchor.coordinate,coordinate);
  const sameAnchor=source?.coordinate?.join(',')===anchor.coordinate.join(',');
  const route=sameAnchor ? source.facilities?.[coordinate.join(',')] : null;
  return {meters,route};
}

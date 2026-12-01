import snapshot from './clinic-trade-footfall-data.json' with {type:'json'};
import sales from './clinic-market-sales-data.json' with {type:'json'};

/** The snapshot contains only provider coordinates matched to an official Seoul trade-area polygon. */
export function providerPedestrianContext(coordinate) {
  if (!Array.isArray(coordinate) || coordinate.length !== 2 || !coordinate.every(Number.isFinite)) return null;
  const [lon, lat] = coordinate;
  const key = lon.toFixed(6) + ',' + lat.toFixed(6);
  const code = snapshot.coordinates[key];
  const area = snapshot.areas[code];
  if (!area) return null;
  const [areaName, areaType, total] = area;
  const reported = sales.areas[code];
  const koreanClinicSales = reported && reported[0]===areaName && reported[1]===areaType
    ? {won:reported[2], period:sales.period, url:sales.source} : null;
  return {areaName, areaType, total, period:snapshot.period, unit:snapshot.unit, sourceUrl:snapshot.sourceUrl,
    boundaryUrl:snapshot.boundaryUrl, boundaryPublished:snapshot.boundaryPublished, koreanClinicSales};
}

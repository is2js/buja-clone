import snapshot from './clinic-trade-footfall-data.json' with {type:'json'};

/** The snapshot contains only provider coordinates matched to an official Seoul trade-area polygon. */
export function providerPedestrianContext(coordinate) {
  if (!Array.isArray(coordinate) || coordinate.length !== 2 || !coordinate.every(Number.isFinite)) return null;
  const [lon, lat] = coordinate;
  const key = lon.toFixed(6) + ',' + lat.toFixed(6);
  const area = snapshot.areas[snapshot.coordinates[key]];
  if (!area) return null;
  const [areaName, areaType, total] = area;
  return {areaName, areaType, total, period:snapshot.period, unit:snapshot.unit, sourceUrl:snapshot.sourceUrl,
    boundaryUrl:snapshot.boundaryUrl, boundaryPublished:snapshot.boundaryPublished};
}

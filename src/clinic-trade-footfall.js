import snapshot from './clinic-trade-footfall-data.json' with {type:'json'};
import sales from './clinic-market-sales-data.json' with {type:'json'};
import {annualSales} from './market-annual-sales.js';

/** The snapshot contains only provider coordinates matched to an official Seoul trade-area polygon. */
export function providerPedestrianContext(coordinate, kind) {
  if (!Array.isArray(coordinate) || coordinate.length !== 2 || !coordinate.every(Number.isFinite)) return null;
  const [lon, lat] = coordinate;
  const key = lon.toFixed(6) + ',' + lat.toFixed(6);
  const code = snapshot.coordinates[key];
  const area = snapshot.areas[code];
  if (!area) return null;
  const [areaName, areaType, total] = area;
  const reported = sales.areas[code];
  const amounts = reported && reported[0]===areaName && reported[1]===areaType ? reported[2] : {};
  const estimate = (code, industry) => {
    const history = amounts[code];
    if (!history) return null;
    const annual = annualSales(history, Number(sales.latestQuarter.slice(0, 4)));
    return {won:history[sales.latestQuarter] ?? null, period:sales.period, url:sales.source, industry, annual};
  };
  // The original coordinate-only lookup exposed the Korean medicine industry independently of clinic type.
  const koreanEstimate = kind===undefined || kind==='koreanClinic' ? estimate('CS200008', '한의원') : null;
  const koreanClinicSales = koreanEstimate?.won != null ? koreanEstimate : null;
  let industrySales = null;
  if (kind==='clinic') industrySales = estimate('CS200006', '일반의원');
  if (kind==='koreanClinic') industrySales = koreanEstimate;
  return {areaName, areaType, total, period:snapshot.period, unit:snapshot.unit, sourceUrl:snapshot.sourceUrl,
    boundaryUrl:snapshot.boundaryUrl, boundaryPublished:snapshot.boundaryPublished, koreanClinicSales, industrySales};
}

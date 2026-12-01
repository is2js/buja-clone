import {distanceMeters} from './walking.js';
import {defaultRadius} from './opening-guide/radii.js';

const sourcePath = `${import.meta.env?.BASE_URL || '/'}data/real/apartments/catchment.json`;
let pending;
const indexes = new WeakMap();
const cellSize = .025;

export function loadApartmentCatchmentData() {
  if (!pending) {
    pending = fetch(sourcePath).then(async response => {
      if (!response.ok) throw new Error('아파트 배후세대 자료를 불러오지 못했습니다.');
      const dataset = await response.json();
      if (dataset.version !== 1 || !Array.isArray(dataset.items)) throw new Error('아파트 배후세대 자료 형식을 확인해 주세요.');
      return dataset;
    }).catch(error => { pending = undefined; throw error; });
  }
  return pending;
}

function validPoint(p) {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) < 85;
}

function spatialIndex(dataset) {
  if (indexes.has(dataset)) return indexes.get(dataset);
  const cells = new Map();
  const seen = new Set();
  for (const row of dataset.items) {
    const [id,name,lon,lat,households,sourceKey] = row;
    if (!id || seen.has(id) || !validPoint([lon,lat])) continue;
    seen.add(id);
    const key = Math.floor(lon / cellSize) + ',' + Math.floor(lat / cellSize);
    if (!cells.has(key)) cells.set(key, []);
    const source = dataset.sources?.[sourceKey];
    cells.get(key).push({id,name,coordinate:[lon,lat],households:Number.isSafeInteger(households) && households > 0 ? households : null,
      sourceKey, pointNote:source?.point || '', asOf:source?.asOf || ''});
  }
  indexes.set(dataset,cells);
  return cells;
}

// A radius is independent of district boundaries, other selected clinics and map zoom.
// The source snapshots do not enumerate all geocoded housing. No matching public
// record is unknown, never a proven zero. A sum of known rows is always partial.
export function getApartmentCatchment(dataset, center, radiusM = defaultRadius) {
  const result = {status:'unavailable', households:null, complexes:[], missingCount:0, radiusM, source:'', asOf:''};
  if (!Array.isArray(dataset?.items) || !validPoint(center) || !Number.isFinite(radiusM) || radiusM <= 0 || radiusM > 5000) return result;
  const cells = spatialIndex(dataset);
  const dy = radiusM / 110000;
  const dx = dy / Math.cos((Math.abs(center[1]) + dy) * Math.PI / 180);
  for (let x = Math.floor((center[0] - dx) / cellSize); x <= Math.floor((center[0] + dx) / cellSize); x++) {
    for (let y = Math.floor((center[1] - dy) / cellSize); y <= Math.floor((center[1] + dy) / cellSize); y++) {
      for (const apt of cells.get(x + ',' + y) || []) {
        const distanceM = distanceMeters(center, apt.coordinate);
        if (distanceM <= radiusM) result.complexes.push({...apt,distanceM:Math.round(distanceM)});
      }
    }
  }
  result.complexes.sort((a,b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id));
  result.missingCount = result.complexes.filter(apt => apt.households === null).length;
  const sources = [...new Set(result.complexes.map(apt => apt.sourceKey))].map(key => dataset.sources?.[key]).filter(Boolean);
  result.source = sources.map(source => source.label).join(' · ');
  result.asOf = [...new Set(sources.map(source => source.asOf))].filter(Boolean).join(' / ');
  if (result.complexes.length) {
    result.status = 'partial';
    const counted = result.complexes.filter(apt => apt.households !== null);
    if (counted.length) result.households = counted.reduce((n,apt) => n + apt.households, 0);
  }
  return result;
}

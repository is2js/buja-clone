import gimhae from './gimhae-properties.json' with {type:'json'};
import namhae from './namhae-properties.json' with {type:'json'};
import {getApartmentCatchment} from '../apartment-catchment.js';
import {distanceMeters} from '../walking.js';

const regions = {gimhae,namhae};
const pointNotes = {gimhae:'주택단지 내 놀이시설 등록 좌표', namhae:'아파트 명부 주 필지의 내부 대표점'};
const houseIndexes = new Map();
const premisesIndexes = new Map();
const cell = .025;

export function propertySources(region) {
  return Object.values(regions[region]?.sources || {});
}

export function regionalHousingCoverage(region) {
  const data = regions[region];
  return data ? {matched:data.items.length,total:data.totalApartments,point:pointNotes[region]} : null;
}

export function regionalCatchment(region,center,radius) {
  const data = regions[region];
  if (data && !houseIndexes.has(region)) {
    const {housing,points} = data.sources;
    houseIndexes.set(region,{items:data.items,sources:{points:{
      label:housing.label+' · '+points.label,point:pointNotes[region],asOf:housing.asOf+' / '+points.asOf,
    }}});
  }
  return getApartmentCatchment(houseIndexes.get(region),center,radius);
}

export function regionalBuildingUse(region,clinicId) {
  const data = regions[region];
  const row = data?.byClinic[clinicId];
  return row ? {...row,asOf:data.sources.ledger.asOf,sourceUrl:data.sources.ledger.url} : null;
}

function premisesIndex(region,data) {
  if (!premisesIndexes.has(region)) {
    const index = new Map();
    const byArea = new Map();
    for (const [id,buildingName,address,lon,lat,mainUse,status,legalCode] of data.premises) {
      const key = Math.floor(lon/cell)+','+Math.floor(lat/cell);
      const row = {id,name:buildingName || address,address,coordinate:[lon,lat],mainUse,status,legalCode};
      if (!index.has(key)) index.set(key,[]);
      index.get(key).push(row);
      for (const areaKey of new Set([legalCode,legalCode.slice(0,8)+'00'])) {
        if (!byArea.has(areaKey)) byArea.set(areaKey,[]);
        byArea.get(areaKey).push(row);
      }
    }
    premisesIndexes.set(region,{cells:index,byArea});
  }
  return premisesIndexes.get(region);
}

export function nearbyFirstKind(region,center,radius) {
  const data = regions[region];
  if (!data || !Array.isArray(center) || center.length!==2 || !center.every(Number.isFinite) ||
      !Number.isFinite(radius) || radius<=0 || radius>5000) return [];
  const [lon,lat] = center;
  if (lat<33 || lat>39 || lon<124 || lon>132) return [];
  const dy = radius/110000, dx = dy/Math.cos((lat+dy)*Math.PI/180);
  const index = premisesIndex(region,data).cells;
  const found = [];
  for (let x=Math.floor((lon-dx)/cell);x<=Math.floor((lon+dx)/cell);x++) {
    for (let y=Math.floor((lat-dy)/cell);y<=Math.floor((lat+dy)/cell);y++) {
      for (const row of index.get(x+','+y) || []) {
        const d = distanceMeters(center,row.coordinate);
        if (d<=radius) found.push({...row,meters:Math.round(d)});
      }
    }
  }
  return found.sort((a,b)=>a.meters-b.meters || a.id.localeCompare(b.id));
}

export function firstKindInArea(region,legalCode,center) {
  const data = regions[region];
  if (!data || !/^\d{10}$/.test(legalCode)) return [];
  const rows = premisesIndex(region,data).byArea.get(String(legalCode)) || [];
  const located = Array.isArray(center) && center.length===2 && center.every(Number.isFinite);
  return rows.map(row=>({...row,meters:located ? Math.round(distanceMeters(center,row.coordinate)) : null}))
    .sort((a,b)=> (located ? a.meters-b.meters : a.address.localeCompare(b.address,'ko')) || a.id.localeCompare(b.id));
}

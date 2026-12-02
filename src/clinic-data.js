import { distanceMeters } from './walking.js';
import {directoryFacilities} from './clinic-directory-updates.js';
import { mapProjection, viewRatio } from './map.js';
import { pathRings, inside } from './dong-boundary.js';
import { isFieldFacility, validCoordinate } from './clinic-notebook.js';

const base = (import.meta.env?.BASE_URL || './') + 'data/clinic/';
const cache = new Map();
export function clinicJson(file) {
  if (!cache.has(file)) {
    const request = fetch(base + file).then(response=>{
      if (!response.ok) throw new Error('자료 요청 실패');
      return response.json();
    }).then(Object.freeze).catch(error=>{cache.delete(file); throw error;});
    cache.set(file,request);
  }
  return cache.get(file);
}
export const isPilotDistrict = code => /^(11\d{3}|4113[135])$/.test(code || '');
const districtRings=new WeakMap();
export function districtAt(coordinate, geo) {
  if (!validCoordinate(coordinate)) return '';
  const p=mapProjection.toXY(...coordinate);
  for (const [code,shape] of Object.entries(geo?.gu || {})) {
    if (!isPilotDistrict(code) || !shape.b) continue;
    const [x,y,w,h]=shape.b;
    if(p[0]<x || p[0]>x+w || p[1]<y || p[1]>y+h) continue;
    if(!districtRings.has(shape)) districtRings.set(shape,pathRings(shape.d));
    if(districtRings.get(shape).reduce((parity,ring)=>parity!==inside(p,ring),false)) return code;
  }
  return '';
}
export const regionKey = r => r?.kind==='dong' ? 'dong:'+r.code : r?.kind==='legal' ? r.code : '';
export function viewportBounds(v) {
  if(!v) return null;
  const [w,n]=mapProjection.toLL(v.x,v.y);
  const [e,s]=mapProjection.toLL(v.x+v.w,v.y+v.w*viewRatio(v));
  return [w,s,e,n];
}
export const contains = (b,p) => p && p[0]>=b[0] && p[0]<=b[2] && p[1]>=b[1] && p[1]<=b[3];
const overlap=(a,b)=>a[2]>=b[0] && a[0]<=b[2] && a[3]>=b[1] && a[1]<=b[3];
export function radiusBounds(p,m) {
  const lat=m/110000,lon=lat/Math.cos(p[1]*Math.PI/180);
  return [p[0]-lon,p[1]-lat,p[0]+lon,p[1]+lat];
}
export async function readShards(shards,bounds) {
  const selected=(shards || []).filter(s=>overlap(s.bounds,bounds));
  const jobs=await Promise.allSettled(selected.map(s=>clinicJson('core/'+s.file)));
  return {rows:jobs.flatMap(j=>j.status==='fulfilled'?j.value:[]),failed:jobs.some(j=>j.status==='rejected')};
}
export function nearbyRows(rows,center,radius) {
  const box=radiusBounds(center,radius);
  return rows.filter(row=>contains(box,row.coordinate)).map(row=>({...row,meters:distanceMeters(center,row.coordinate)}))
    .filter(row=>row.meters<=radius).sort((a,b)=>a.meters-b.meters || a.name.localeCompare(b.name,'ko'));
}
export function quality(source,failed=false) {
  if(failed) return '조회 실패';
  if(source?.status==='partial') return '일부 자료';
  if(!['ready','available'].includes(source?.status)) return '자료 없음';
  return '';
}
export function countLabel(count,source,failed=false) {
  const note=quality(source,failed);
  return note==='자료 없음' || (failed && !count) ? note : Number(count || 0).toLocaleString()+'곳'+(note?' · '+note:'');
}
export async function compareAt(candidate,radius,core,context) {
  const bounds=radiusBounds(candidate.coordinate,radius);
  const [f,s]=await Promise.all([readShards(core?.shards,bounds),readShards(core?.shopShards,bounds)]);
  const facilities=nearbyRows(f.rows.filter(isFieldFacility),candidate.coordinate,radius);
  const counts={}, shops={};
  for (const f of facilities) counts[f.kind]=(counts[f.kind]||0)+1;
  let totalShops=0;
  for (const [lon,lat,index] of s.rows) {
    if(!contains(bounds,[lon,lat]) || distanceMeters(candidate.coordinate,[lon,lat])>radius) continue;
    const category=core.shopCategories[index] || '기타';
    shops[category]=(shops[category]||0)+1; totalShops++;
  }
  const access=nearbyRows(context?.points || [],candidate.coordinate,radius);
  const directory=directoryFacilities(f.rows,core?.sources?.facilities?.asOf);
  const listed=directory === f.rows ? facilities : nearbyRows(directory.filter(isFieldFacility),candidate.coordinate,radius);
  return {counts,facilities:listed,access,shopCount:totalShops,shops:Object.entries(shops).sort((a,b)=>b[1]-a[1]),
    medicalFailure:f.failed,shopFailure:s.failed};
}


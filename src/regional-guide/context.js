import registry from './medical-context.json' with {type:'json'};
import {distanceMeters} from '../walking.js';

export const medicalSource=registry.source;
export const medicalDetails=(region,id)=>registry.regions[region]?.details[id] ?? {};
export function referralContext(region,center,radius){
  if(!Array.isArray(center) || !Number.isFinite(radius))return [];
  return registry.regions[region].nearby.map(r=>({...r,meters:distanceMeters(center,r.coordinate)}))
    .filter(r=>r.meters<=radius).sort((a,b)=>a.meters-b.meters);
}
export function orderDirectory(rows,order){
  if(order!=='opened')return rows;
  return [...rows].sort((a,b)=>(b.closedOn || b.openedOn || '').localeCompare(a.closedOn || a.openedOn || '') || a.meters-b.meters);
}

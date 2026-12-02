import snapshot from './street-review.json' with {type:'json'};
import {distanceMeters} from '../walking.js';

export const streetDates = {shops:snapshot.asOf,medical:snapshot.medicalAsOf,ledger:snapshot.ledgerAsOf};
export const lifeCategories = snapshot.lifeCategories;
const calculated = new WeakMap();
const empty = () => ({blocks:[],buildings:[],totalEligible:0,totalFirst:0});

function sameArea(legalCode,areaCode) {
  return !areaCode || legalCode===areaCode || (areaCode.endsWith('00') && areaCode.slice(0,8)===legalCode.slice(0,8));
}

function topBlocks(regionData,anchor,radius,areaCode){
  const groups=new Map();
  for(const [grid,legalCode,lon,lat,address,total,retail,services,education] of regionData.cells){
    if(!sameArea(legalCode,areaCode)) continue;
    const coordinate=[lon,lat], meters=distanceMeters(anchor.coordinate,coordinate);
    // At a circular edge include only subdivisions with an observed reference address in range.
    if(!areaCode && meters>radius) continue;
    let block=groups.get(grid);
    if(!block){
      block={id:'block-'+grid,name:address,address,coordinate,meters,total:0,retail:0,services:0,education:0,life:0};
      groups.set(grid,block);
    }
    if(meters<block.meters){
      Object.assign(block,{name:address,address,coordinate,meters});
    }
    block.total+=total;block.retail+=retail;block.services+=services;block.education+=education;
    block.life+=retail+services+education;
  }
  return [...groups.values()].sort((a,b)=>b.life-a.life || b.total-a.total || a.meters-b.meters || a.id.localeCompare(b.id))
    .slice(0,3).map((b,i)=>({...b,rank:i+1,meters:Math.round(b.meters),role:'block'}));
}

export function firstVisitEvidence(region,anchor,radius,practice,premises,areaCode=null){
  const regionData=snapshot.regions[region];
  if(!regionData || !Array.isArray(anchor?.coordinate) || anchor.coordinate.length!==2 || !anchor.coordinate.every(Number.isFinite) ||
      !Array.isArray(premises) || !Number.isFinite(radius) || radius<=0 || radius>5000 || (areaCode && !/^\d{10}$/.test(areaCode))) return empty();
  const western=practice==='western' || practice==='clinic';
  const key=[region,anchor.id,anchor.coordinate.join(','),areaCode || radius,western].join('/');
  // Both the map and the evidence panel receive the same read-only candidate array.
  let cache=calculated.get(premises);
  if(!cache){cache=new Map();calculated.set(premises,cache);}
  if(cache.has(key))return cache.get(key);
  const blocks=topBlocks(regionData,anchor,radius,areaCode);
  const eligible=[];
  let totalFirst=0;
  for(const premise of premises){
    if(premise.status!=='first' || !sameArea(premise.legalCode,areaCode)) continue;
    if(!areaCode && distanceMeters(anchor.coordinate,premise.coordinate)>radius)continue;
    totalFirst++;
    const data=regionData.profiles[premise.id];
    if(!data || regionData.missingMedicalPoints || (western && regionData.directUnknown)) continue;
    const [grid,households,complexCount,korean,west,life,occupiedKorean,occupiedWestern,wing,otherUse,floors]=data;
    if(western?occupiedWestern:occupiedKorean)continue;
    const direct=western?west:korean;
    eligible.push({...premise,grid,households,complexCount,korean,western:west,life,direct,wing,otherUse,floors,
      ratio:households/(1+direct),role:'building'});
  }
  eligible.sort((a,b)=>b.ratio-a.ratio || b.life-a.life || a.meters-b.meters || a.id.localeCompare(b.id));
  const buildings=[],seen=new Set();
  for(const b of eligible){
    if(seen.has(b.grid)) continue;
    buildings.push({...b,rank:buildings.length+1});
    seen.add(b.grid);
    if(buildings.length===3)break;
  }
  const result={blocks,buildings,totalFirst,totalEligible:eligible.length};
  cache.set(key,result);
  return result;
}

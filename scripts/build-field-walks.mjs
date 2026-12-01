import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {computeWalkingRoute, distanceMeters, findNearestEdge} from '../src/walking.js';
import {decodeTerrarium, worldPixel} from '../src/terrain-data.js';
import {firstShopArea,shopAreasForRadius} from '../src/opening-guide/shop-areas.js';
import {guideRadii} from '../src/opening-guide/radii.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const source=path.join(root,'src/opening-guide'), cache=path.join(root,'work/route-input/field');
const graph=json(path.join(root,'work/route-input/survey-corridor.json'));
const meta=json(path.join(cache,'inputs.json'));
const guide=json(path.join(root,'src/opening-guide-data.json'));
const tiles=new Map(), zoom=meta.demZoom;
const round=n=>Math.round(n*10)/10;

function pixel(x,y){
  const tx=Math.floor(x/256),ty=Math.floor(y/256),key=zoom+'-'+tx+'-'+ty;
  if(!tiles.has(key)){
    const filename=path.join(cache,key+'.rgba');
    const value=fs.existsSync(filename)?fs.readFileSync(filename):null;
    if(value && value.length!==256*256*4)throw new Error('잘못된 DEM 타일 '+key);
    tiles.set(key,value);
  }
  const data=tiles.get(key);
  if(!data)return null;
  const i=((y-ty*256)*256+x-tx*256)*4;
  return decodeTerrarium(data[i],data[i+1],data[i+2],data[i+3]);
}
function sample(points){
  return points.map(([lon,lat])=>{
    const [x,y]=worldPixel(lon,lat,zoom), x0=Math.floor(x),y0=Math.floor(y);
    const dx=x-x0,dy=y-y0, h=[pixel(x0,y0),pixel(x0+1,y0),pixel(x0,y0+1),pixel(x0+1,y0+1)];
    return h.every(Number.isFinite)?(h[0]*(1-dx)+h[1]*dx)*(1-dy)+(h[2]*(1-dx)+h[3]*dx)*dy:null;
  });
}
function uphill(profile){
  // Compare two successive ~30m intervals; ignore short tails at the destination.
  const segments=profile.slice(2).map((p,i)=>{
    const run=p.distanceMeters-profile[i].distanceMeters;
    return run>=59.99?(p.elevation-profile[i].elevation)/run*100:null;
  }).filter(Number.isFinite);
  return segments.length ? round(Math.max(0,...segments)):null;
}
async function routeTo(starts,end,keepGeometry){
  const exits=starts.slice(1).map((s,i)=>({index:i+1,meters:distanceMeters(s.coordinate,end)}))
    .sort((a,b)=>a.meters-b.meters||a.index-b.index);
  // Prefer verified entrances. A station representative point is the disclosed fallback.
  const ordered=[...exits.map(e=>e.index),0];
  const distanceFrom=id=>Math.round(distanceMeters(starts[id].coordinate,end));
  let reason='snap_too_far';
  if(findNearestEdge(graph,end)){
    for (const origin of ordered){
      if(!starts[origin].snaps)continue;
      const result=await computeWalkingRoute({graph,start:starts[origin].coordinate,end,sampleElevations:sample});
      if(!Number.isFinite(result.distanceMeters)){reason=result.status;continue;}
      const direct=distanceFrom(origin);
      if(result.distanceMeters>direct*4+300){reason='uncertain_detour';continue;}
      if(result.distanceMeters < 5 || result.distanceMeters <= result.startSnapMeters+result.endSnapMeters){
        reason='uncertain_access';continue;
      }
      const row={origin,direct,meters:Math.round(result.distanceMeters),snap:[round(result.startSnapMeters),round(result.endSnapMeters)]};
      if(result.status==='ok' && result.distanceMeters>=60){
        row.up=round(result.elevationGainMeters);row.down=round(result.elevationLossMeters);row.uphill=uphill(result.profile);
      }
      if(keepGeometry) row.path=result.geometry.map(p=>p.map(n=>Math.round(n*1e6)/1e6));
      return row;
    }
  }
  return {origin:ordered[0],direct:distanceFrom(ordered[0]),reason};
}

const output=path.join(source,'field-walks');
fs.mkdirSync(output,{recursive:true});
for(const site of [...guide.sites,...guide.comparisonSites]){
  const areas=json(path.join(source,'shop-areas',site.id+'.json'));
  const snap={site:site.id,sourceDate:meta.osmTimestamp,demChecked:meta.demChecked,shopDate:areas.asOf,starts:[
    {label:site.anchorName,coordinate:site.coordinate},
    ...meta.entrances[site.id].map(e=>({label:site.name+' '+e.ref+'번 출구',coordinate:e.coordinate,osmNode:e.node})),
  ],stops:{},facilities:{},alternatives:{}};
  const starts=snap.starts.map(s=>({...s,snaps:!!findNearestEdge(graph,s.coordinate)}));
  for(const radius of guideRadii){
    const {areas:list}=shopAreasForRadius(areas,radius);
    const best=firstShopArea(list,site.coordinate);
    if(!best) continue;
    snap.stops[radius]={cell:best.id,coordinate:best.coordinate,...await routeTo(starts,best.coordinate,true)};
  }
  for(const row of site.nearby){
    if(!['clinic','koreanClinic','hospital','koreanHospital'].includes(row.kind))continue;
    const key=row.coordinate.join(',');
    if(!Object.hasOwn(snap.facilities,key))snap.facilities[key]=await routeTo(starts,row.coordinate,false);
  }
  for(const radius of guideRadii){
    if(!snap.stops[radius] || Number.isFinite(snap.stops[radius].meters))continue;
    const available=site.nearby.filter(row=>row.meters<=radius && Number.isFinite(snap.facilities[row.coordinate?.join(',')]?.meters))
      .sort((a,b)=>a.meters-b.meters||a.name.localeCompare(b.name,'ko'));
    const choices={};
    for (const practice of ['korean','western']){
      const competitors=available.filter(p=>p.kind==='koreanClinic'||(p.kind==='clinic'&&(p.orthopedics||p.pain)));
      const row=competitors.find(p=>practice==='korean'?p.kind==='koreanClinic':p.kind==='clinic') || competitors[0];
      if(row)choices[practice]={name:row.name,coordinate:row.coordinate,...await routeTo(starts,row.coordinate,true)};
    }
    snap.alternatives[radius]=choices;
  }
  const dest=path.join(output,site.id+'.json');
  fs.writeFileSync(dest+'.tmp',JSON.stringify(snap)+'\n');
  fs.renameSync(dest+'.tmp',dest);
  console.log(site.id, JSON.stringify(snap.stops[500] && [snap.stops[500].meters,snap.stops[500].uphill]),'facilities',Object.keys(snap.facilities).length);
}

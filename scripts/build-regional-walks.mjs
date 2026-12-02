import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {computeWalkingRoute,distanceMeters,findNearestEdge} from '../src/walking.js';
import {visitDirectory} from '../src/gimhae-guide/evaluation.js';
import {cachedTerrainSampler,uphill} from './cached-walk-terrain.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const data=name=>read(path.join(root,'src',name+'.json'));
const cache=path.join(root,'work/route-input/regional');
const meta=read(path.join(cache,'inputs.json'));
const sample=cachedTerrainSampler(cache,meta.demZoom);
const round=n=>Math.round(n*10)/10;
const hall=data('namhae-regions').hall;
const anchors={
  gimhae:data('gimhae-transit').stations.map(s=>({id:s.id,label:s.name+' 대표점',coordinate:[s.lng,s.lat]})),
  namhae:[{id:'namhae-county-hall',label:'남해군청 대표점',coordinate:hall.coordinate}],
};

const sites={};
for(const [region,places] of Object.entries(anchors)){
  const graph=read(path.join(cache,region+'.json'));
  if(graph.source.asOf!==meta.asOf.slice(0,10))throw Error('보행망 원천 기준일 불일치');
  const directory=visitDirectory(data(region+'-clinics')).filter(r=>Array.isArray(r.coordinate));
  for(const place of places){
    const exits=(meta.entrances?.[place.id] || []).map(e=>({coordinate:e.coordinate,label:place.label.replace(' 대표점','')+' '+e.ref+'번 출구'}));
    const facilities={};
    for(const row of directory){
      const end=row.coordinate, key=end.join(',');
      if(Object.hasOwn(facilities,key) || distanceMeters(place.coordinate,end)>1500)continue;
      const starts=[...exits].sort((a,b)=>distanceMeters(a.coordinate,end)-distanceMeters(b.coordinate,end));
      starts.push(place);
      let reason='snap_too_far';
      if(findNearestEdge(graph,end)){
        for(const start of starts){
          const route=await computeWalkingRoute({graph,start:start.coordinate,end,sampleElevations:sample});
          if(!Number.isFinite(route.distanceMeters)){reason=route.status;continue;}
          if(route.distanceMeters>4*distanceMeters(start.coordinate,end)+300){reason='uncertain_detour';continue;}
          if(route.distanceMeters<=Math.max(5,route.startSnapMeters+route.endSnapMeters)){reason='uncertain_access';continue;}
          const measured={origin:start.label,start:start.coordinate,meters:Math.round(route.distanceMeters),
            minutes:Math.ceil(route.distanceMeters/4000*60),snap:[round(route.startSnapMeters),round(route.endSnapMeters)],
            path:route.geometry.map(p=>p.map(v=>Math.round(v*1e6)/1e6))};
          if(route.status==='ok' && route.distanceMeters>=60){
            measured.uphill=uphill(route.profile);
            measured.up=round(route.elevationGainMeters);
            measured.down=round(route.elevationLossMeters);
          }
          facilities[key]=measured;
          break;
        }
      }
      facilities[key]??={reason};
    }
    sites[place.id]={coordinate:place.coordinate,facilities};
    console.log(place.id,Object.values(facilities).filter(r=>Number.isFinite(r.meters)).length,'of',Object.keys(facilities).length);
  }
}
const output=path.join(root,'src/regional-guide/walks.json');
const result={source:{asOf:meta.asOf,demChecked:meta.demChecked,url:'https://www.openstreetmap.org/copyright',terrainUrl:'https://registry.opendata.aws/terrain-tiles/',license:'ODbL 1.0'},sites};
fs.writeFileSync(output+'.tmp',JSON.stringify(result)+'\n');
fs.renameSync(output+'.tmp',output);

import fs from 'node:fs';
import path from 'node:path';
import {decodeTerrarium, worldPixel} from '../src/terrain-data.js';

export function cachedTerrainSampler(cache,zoom) {
  const tiles=new Map();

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
  return function sample(points){
    return points.map(([lon,lat])=>{
      const [x,y]=worldPixel(lon,lat,zoom), x0=Math.floor(x),y0=Math.floor(y);
      const dx=x-x0,dy=y-y0, h=[pixel(x0,y0),pixel(x0+1,y0),pixel(x0,y0+1),pixel(x0+1,y0+1)];
      return h.every(Number.isFinite)?(h[0]*(1-dx)+h[1]*dx)*(1-dy)+(h[2]*(1-dx)+h[3]*dx)*dy:null;
    });
  };
}

const round=n=>Math.round(n*10)/10;
export function uphill(profile){
  // Compare two successive ~30m intervals; ignore short tails at the destination.
  const segments=profile.slice(2).map((p,i)=>{
    const run=p.distanceMeters-profile[i].distanceMeters;
    return run>=59.99?(p.elevation-profile[i].elevation)/run*100:null;
  }).filter(Number.isFinite);
  return segments.length ? round(Math.max(0,...segments)):null;
}

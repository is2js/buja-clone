import {toLL,toXY} from '../map-projection.js';

const files={
  gimhae:new URL('./road-backdrop/gimhae.json',import.meta.url).href,
  namhae:new URL('./road-backdrop/namhae.json',import.meta.url).href,
};
const packs=new Map();

export function loadRegionalRoads(region) {
  if(!packs.has(region)){
    const result=fetch(files[region]).then(r=>{
      if(!r.ok)throw Error('지역 도로 자료를 열 수 없습니다.');
      return r.json();
    }).catch(error=>{packs.delete(region);throw error;});
    packs.set(region,result);
  }
  return packs.get(region);
}

export function roadBackdropUrl(region){return files[region];}

// The index and deltas are in 1/100000 degree. Project only lines in the current view’s cells.
export function visibleRoadPaths(pack,view){
  const [west,north]=toLL(view.x,view.y),[east,south]=toLL(view.x+view.w,view.y+view.w*view.ratio);
  const [w,s,e,n]=pack.bounds;
  if(w>east || s>north || e<west || n<south)return [];
  const index=value=>Math.floor(value*pack.scale/pack.cell);
  const keys=new Set();
  for(let x=index(Math.max(w,west));x<=index(Math.min(e,east));x++){
    for(let y=index(Math.max(s,south));y<=index(Math.min(n,north));y++){
      for(const id of pack.cells[x+','+y] || []) keys.add(id);
    }
  }
  const perPixel=view.w/view.pixelWidth;
  const groups=pack.classes.map(()=>[]);
  for(const id of keys){
    const row=pack.ways[id], kind=row[0];
    if((kind===2 && perPixel>.085) || (kind===1 && perPixel>.52))continue;
    let x=row[1],y=row[2];
    const segments=[];
    let minX=x,maxX=x,minY=y,maxY=y;
    for(let i=1;i<row.length;i+=2){
      if(i>1){x+=row[i];y+=row[i+1];}
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      const [px,py]=toXY(x/pack.scale,y/pack.scale);
      segments.push((i===1?'M':'L')+px.toFixed(3)+','+py.toFixed(3));
    }
    if(minX/pack.scale<=east && maxX/pack.scale>=west && minY/pack.scale<=north && maxY/pack.scale>=south)
      groups[kind].push(segments.join(''));
  }
  return groups.map((lines,i)=>({kind:pack.classes[i],d:lines.join('')})).filter(row=>row.d).reverse();
}

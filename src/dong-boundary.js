import { mapProjection } from './map.js';

// The two boundary datasets use absolute M/L or relative l commands.
export function pathRings(path) {
  const tokens = path?.match(/[MLZmlz]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || [];
  const rings = []; let ring = [], command = '', x=0, y=0, sx=0, sy=0, i=0;
  const flush = () => { if (ring.length >= 3) { if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1]) ring.push([...ring[0]]); rings.push(ring); } ring=[]; };
  while (i < tokens.length) {
    if (/^[MLZmlz]$/.test(tokens[i])) {
      command=tokens[i++];
      if (command === 'Z' || command === 'z') { x=sx; y=sy; flush(); command=''; continue; }
      if ((command === 'M' || command === 'm') && ring.length) flush();
    }
    if (!command || i+1>=tokens.length || /^[MLZmlz]$/.test(tokens[i]) || /^[MLZmlz]$/.test(tokens[i+1])) break;
    const a=Number(tokens[i++]), b=Number(tokens[i++]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) break;
    x=command === 'm' || command === 'l' ? x+a : a; y=command === 'm' || command === 'l' ? y+b : b;
    if (command === 'M' || command === 'm') { sx=x; sy=y; command=command === 'M' ? 'L' : 'l'; }
    ring.push([x,y]);
  }
  flush(); return rings;
}

export function inside(point, ring) {
  let result=false;
  for (let i=0,j=ring.length-1; i<ring.length; j=i++) {
    const [x,y]=ring[i], [a,b]=ring[j];
    if ((y>point[1]) !== (b>point[1]) && point[0] < (a-x)*(point[1]-y)/(b-y)+x) result=!result;
  }
  return result;
}

// Pick the midpoint of a wide interior interval. The even-odd crossings account
// for islands and holes without assigning a point from an enclosing district.
function interiorPoint(rings) {
  let longest = 0, best;
  for (const ring of rings) {
    let bottom = Infinity, top = -Infinity;
    for (const [,y] of ring) {bottom=Math.min(bottom,y); top=Math.max(top,y);}
    const y=(bottom+top)/2, xs=[];
    for (const outline of rings) {
      for (let i=1;i<outline.length;i++) {
        const [x1,y1]=outline[i-1], [x2,y2]=outline[i];
        if ((y1>y)!==(y2>y)) xs.push(x1+(x2-x1)*(y-y1)/(y2-y1));
      }
    }
    xs.sort((a,b)=>a-b);
    for (let i=0;i+1<xs.length;i+=2) {
      const width=xs[i+1]-xs[i];
      if (width>longest) {longest=width; best=[xs[i]+width/2,y];}
    }
  }
  return best;
}

const cached = new WeakMap();
export function createDongBoundary(region, geo) {
  if (!region || !['dong','legal'].includes(region.kind)) return null;
  const shape=region.kind === 'dong' ? geo?.dong?.[region.code] : region;
  const path=region.kind === 'dong' ? shape?.d : shape?.path;
  if (!path) return null;
  const saved=cached.get(shape);
  if (saved?.path === path) return saved.result;
  const rings=pathRings(path);
  if (!rings.length) return null;
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
  for (const ring of rings) for (const [x,y] of ring) {
    left=Math.min(left,x); right=Math.max(right,x); top=Math.min(top,y); bottom=Math.max(bottom,y);
  }
  const containsXY = point => point && point[0]>=left && point[0]<=right && point[1]>=top && point[1]<=bottom &&
    rings.reduce((parity,ring)=>parity !== inside(point,ring),false);
  const midpoint=[(left+right)/2,(top+bottom)/2];
  const anchor=containsXY(shape.c) ? shape.c : containsXY(midpoint) ? midpoint : interiorPoint(rings);
  if (!anchor) return null;
  const [west,north]=mapProjection.toLL(left,top), [east,south]=mapProjection.toLL(right,bottom);
  const result={
    center:mapProjection.toLL(...anchor), bounds:[west,south,east,north],
    contains(point) {return Array.isArray(point) && point.length===2 && point.every(Number.isFinite) && containsXY(mapProjection.toXY(...point));},
  };
  cached.set(shape,{path,result});
  return result;
}

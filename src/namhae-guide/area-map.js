import {toXY} from '../map-projection.js';
const ns = 'http://www.w3.org/2000/svg';
function element(tag,attributes,text) {
  const node = document.createElementNS(ns,tag);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,String(value));
  if (text) node.textContent = text;
  return node;
}

export function drawAreaMap(svg, regions, bounds, selected, hall, pick, facilities, inspect) {
  const [x,y,w,h] = bounds;
  const pad = Math.max(w,h)*0.055;
  svg.setAttribute('viewBox',[x-pad,y-pad,w+2*pad,h+2*pad].join(' '));
  const group = element('g',{'fill-rule':'evenodd'});
  const labels = element('g',{'aria-hidden':'true','pointer-events':'none'});
  const fontSize = Math.max(w,h)*0.032;
  for (const region of regions) {
    const path = element('path',{d:region.path,class:'nh-boundary','data-code':region.code,role:'button',
      tabindex:0,'aria-label':region.name,'aria-pressed':region.code===selected});
    path.append(element('title',{},region.name));
    path.addEventListener('click',()=>pick(region.code));
    path.addEventListener('keydown',event=>{
      if (event.key==='Enter' || event.key===' ') {
        event.preventDefault();pick(region.code);
        queueMicrotask(()=>svg.querySelector('[data-code="'+region.code+'"]')?.focus());
      }
    });
    group.append(path);
    if (region.labelPoint) {
      const [lx,ly] = region.labelPoint;
      labels.append(element('text',{x:lx,y:ly,'font-size':fontSize,'text-anchor':'middle',
        'dominant-baseline':'central','stroke-width':fontSize*.19},region.name));
    }
  }
  if (hall.x>=x && hall.x<=x+w && hall.y>=y && hall.y<=y+h) {
    labels.append(element('circle',{cx:hall.x,cy:hall.y,r:fontSize*.38,class:'nh-office-dot'}));
  }
  const markers = element('g',{});
  const groups = new Map();
  for (const row of facilities) {
    if (!row.coordinate) continue;
    const key = row.coordinate.join(',');
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  for (const rows of groups.values()) {
    const [cx,cy] = toXY(...rows[0].coordinate);
    const names = rows.map(r=>r.name).join(' · ');
    const dot = element('circle',{cx,cy,r:fontSize*.34,role:'button',tabindex:0,
      class:'nh-med-dot '+rows[0].kind,'aria-label':names});
    dot.append(element('title',{},names));
    dot.addEventListener('click',()=>inspect(rows));
    dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();inspect(rows);}});
    markers.append(dot);
  }
  svg.replaceChildren(group,labels,markers);
}

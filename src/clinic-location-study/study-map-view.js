import {validCoordinate} from '../clinic-notebook.js';
import {distanceMeters} from '../walking.js';
import {fitMapBounds, mapProjection} from '../map.js';
import {SVG_WORLD_WIDTH} from '../map-projection.js';

export function studyFocusPeers(clinic,anchor,markers) {
  const neighbours=markers.filter(({kind,coordinate})=>kind==='neighbour' &&
    (coordinate[0]!==anchor.coordinate[0] || coordinate[1]!==anchor.coordinate[1]));
  const ranked=neighbours.map(({coordinate})=>({
    coordinate,clinicDistance:distanceMeters(clinic.coordinate,coordinate),anchorDistance:distanceMeters(anchor.coordinate,coordinate),
  })).sort((a,b)=>{
    // Prefer a clinic near the selected practice. At the outer edge, use neighbours of the station.
    return Number(b.clinicDistance<=500)-Number(a.clinicDistance<=500) ||
      (a.clinicDistance<=500?a.clinicDistance-b.clinicDistance:a.anchorDistance-b.anchorDistance);
  });
  if(!ranked.length)return [];
  const points=[ranked[0].coordinate],second=ranked[1];
  // A second nearby practice adds context if it occupies essentially the same street block.
  if(second && distanceMeters(second.coordinate,points[0])<=130)points.push(second.coordinate);
  return points;
}

export function studyOverview(clinic, anchor, width, height, nearby=[]) {
  if (!validCoordinate(clinic?.coordinate) || !validCoordinate(anchor?.coordinate) || !(width > 0 && height > 0)) return null;
  const coordinates=[clinic.coordinate,anchor.coordinate,...nearby.filter(validCoordinate)];
  const points=coordinates.map(point=>mapProjection.toXY(...point));
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  // Give even a pair in the same building enough street context to recognise the block.
  const w=Math.max(1.7,right-left),h=Math.max(1.7,bottom-top);
  return fitMapBounds([(left+right-w)/2,(top+bottom-h)/2,w,h],.37,{width,height});
}

export function studyCamera(view) {
  return {
    center:mapProjection.toLL(view.x+view.w/2,view.y+view.w*view.ratio/2),
    zoom:Math.log2(SVG_WORLD_WIDTH*view.pixelWidth/(view.w*512)),
    pitch:43,bearing:0,
  };
}

export function studyMarkers(active, anchor, rows) {
  if (!validCoordinate(active?.coordinate) || !validCoordinate(anchor?.coordinate)) return [];
  const groups=new Map(), seen=new Set([active.id]);
  const chosen={kind:'selected', coordinate:active.coordinate, rows:[active]};
  groups.set(active.coordinate.join(','),chosen);
  // The study also supplies known neighbours just outside its outer station catchments.
  for(const clinic of rows || []) {
    if (seen.has(clinic.id) || !validCoordinate(clinic.coordinate)) continue;
    if (distanceMeters(clinic.coordinate,active.coordinate)>500 && distanceMeters(clinic.coordinate,anchor.coordinate)>500) continue;
    seen.add(clinic.id);
    const key=clinic.coordinate.join(',');
    if(!groups.has(key)) groups.set(key,{kind:'neighbour',coordinate:clinic.coordinate,rows:[]});
    groups.get(key).rows.push(clinic);
  }
  return [...groups.values(),{kind:'anchor',coordinate:anchor.coordinate,rows:[anchor]}];
}

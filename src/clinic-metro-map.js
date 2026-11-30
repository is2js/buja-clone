// Drawing consumes explicit station coordinates and supplied route segments only.
// The display order never implies a route between two stations.
export const metroColor = value => /^#[\da-f]{6}$/i.test(value) ? value : '#516575';
const valid = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0])<=180 && Math.abs(p[1])<=85;
const escape = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bundang = line => /수인[·ㆍ\s]?분당|^분당선$/.test(line?.name || '');

export function metroStationName(row) {
  const name = row?.name?.trim() || '이름 미등록';
  return name.endsWith('역') ? name : name+'역';
}

function stationSymbol(station) {
  const lines = station.lines || [];
  const primary = lines.find(bundang) || lines[0];
  const transfer = lines.length > 1;
  const name = metroStationName(station);
  return {station,name,transfer,color:metroColor(primary?.color),
    priority:(primary && bundang(primary) ? 8 : 0) + (transfer ? 4 : 0),
    label:[name,...lines.map(line=>line.name),transfer?'환승':''].filter(Boolean).join(' · ')};
}

export function visibleMetroStations(stations, {project,width,height}) {
  const candidates = [];
  for (const row of stations || []) {
    if (!row?.id || !valid(row.coordinate)) continue;
    const p = project(row.coordinate);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x<0 || p.y<0 || p.x>width || p.y>height) continue;
    candidates.push({...stationSymbol(row),x:p.x,y:p.y});
  }
  candidates.sort((a,b)=>b.priority-a.priority || String(a.station.id).localeCompare(String(b.station.id)));
  const symbols = [], labels = [];
  for (const s of candidates) {
    if (symbols.some(p=>Math.abs(p.x-s.x)<16 && Math.abs(p.y-s.y)<16)) continue;
    symbols.push(s);
    if (symbols.length >= 110) break;
  }
  // Reserve dot targets first. A label may move to the other side of its
  // station, but its clickable area must not cover a neighboring stop.
  for (const s of symbols) {
    s.showLabel = false;
    if (labels.length >= 36) continue;
    s.labelWidth = 11 + s.name.length*12;
    for (const flip of [false,true]) {
      const left = flip ? s.x-s.labelWidth : s.x;
      const right = flip ? s.x : s.x+s.labelWidth;
      if (left<0 || right>width) continue;
      if (symbols.some(p=>p!==s && p.x>left-12 && p.x<right+12 && Math.abs(s.y-p.y)<21)) continue;
      if (labels.some(p=>left<p.right+4 && right+4>p.left && Math.abs(s.y-p.y)<22)) continue;
      s.flip=flip; s.showLabel=true;
      labels.push({left,right,y:s.y});
      break;
    }
  }
  return symbols;
}

export function metroFeatures(segments) {
  return {type:'FeatureCollection',features:(segments || []).filter(s=>Array.isArray(s.coordinates) &&
    s.coordinates.length>=2 && s.coordinates.every(valid)).map(s=>({
      type:'Feature',properties:{lineId:s.lineId,name:String(s.name || ''),color:metroColor(s.color)},
      geometry:{type:'LineString',coordinates:s.coordinates}
    }))};
}

export function metroSvg(transit,view,projection) {
  if (!transit) return {routes:'',stops:''};
  const {w,x,y,pixelWidth:width}=view;
  const scale=width/w, height=width*view.ratio;
  const project = coordinate=>{
    const [a,b]=projection.toXY(...coordinate);
    return {x:(a-x)*scale,y:(b-y)*scale};
  };
  const paths=[];
  for(const feature of metroFeatures(transit.segments).features) {
    const points=feature.geometry.coordinates.map(project);
    if (points.every(p=>p.x<0) || points.every(p=>p.y<0) || points.every(p=>p.x>width) || points.every(p=>p.y>height)) continue;
    const pairs=points.map(p=>(x+p.x/scale)+','+(y+p.y/scale)).join(' ');
    paths.push('<polyline class="clinic-metro-line" points="'+pairs+'" stroke="'+feature.properties.color+'"/>');
  }
  const stations=visibleMetroStations(transit.stations,{width,height,project}).map(s=>{
    const [lng,lat]=projection.toXY(...s.station.coordinate);
    const name=s.showLabel ? '<rect class="metro-hit metro-label-hit" x="'+(s.flip?-s.labelWidth:0)+'" y="-10" width="'+s.labelWidth+'" height="20"/><text class="clinic-metro-name" text-anchor="'+(s.flip?'end':'start')+'" x="'+(s.flip?-9:9)+'" y="4">'+escape(s.name)+'</text>' : '';
    const transfer = s.transfer ? '<circle r="2" fill="#263846"/>' : '';
    return '<g class="clinic-metro-stop" data-clinic-metro="'+escape(s.station.id)+'" role="button" tabindex="0" aria-label="'+escape(s.label)+'" transform="translate('+lng+' '+lat+') scale('+(1/scale)+')"><title>'+escape(s.label)+'</title><circle class="metro-hit" r="12"/><circle r="'+(s.transfer?6.5:5.4)+'" fill="white" stroke="'+s.color+'" stroke-width="3"/>'+transfer+name+'</g>';
  });
  return {routes:paths.join(''),stops:stations.join('')};
}

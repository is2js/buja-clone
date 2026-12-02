import { CLINIC_KINDS, isFieldFacility } from './clinic-notebook.js';
import { metroSvg, metroStationName, metroColor } from './clinic-metro-map.js';
import { clinicCoverage, clinicDateLabel, clinicGroupStatus, clinicPreviewLines, clinicPreviewText, clinicSupplementLabel, compactOpeningMonth, isRecentClinicOpening } from './clinic-marker-label.js';

// Both renderers use the same point grid and geographic radius. The grid only
// reduces the number of drawn symbols. Analytics always use the original rows.
const radians = Math.PI / 180;
const earth = 6371008.8;
const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85;
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const indexCache = new WeakMap();
const tile = n => Math.floor(n * 40);
const tileKey = (x,y) => x + ':' + y;
const clinicMarkers = Object.freeze({
  clinic:       {symbol:'의',   style:'clinic'},
  koreanClinic: {symbol:'한',   style:'korean-clinic'},
  koreanHospital:{symbol:'한방', style:'korean-hospital'},
  hospital:     {symbol:'양방', style:'hospital'},
  pharmacy:     {symbol:'약',   style:'pharmacy'}
});

export function clinicDirectionsUrl(row) {
  if (!validPoint(row?.coordinate) || !row.name) return '';
  const [lng,lat] = row.coordinate;
  return 'https://map.kakao.com/link/to/' + encodeURIComponent(row.name) + ',' + lat + ',' + lng;
}

async function clinicCopyText(value,label) {
  if (!value) return '';
  try {
    await navigator.clipboard.writeText(value);
    return label+' 복사됨';
  } catch {
    return label+' 선택 후 복사해 주세요.';
  }
}

export const clinicMapTools = {
  clinicMarkers, clinicDirectionsUrl, clinicCopyText, clinicCoverage, clinicDateLabel, clinicSupplementLabel, compactOpeningMonth, isRecentClinicOpening, metroStationName, metroColor,
  clinicStationCard:null,
  clinicOpenStation(station) {
    this.clinicDismiss();
    this.closeDongBuilding?.();
    this.selectedGtx=null; this.selectedApartment=null; this.selectedApartmentGroup=null;
    this.clinicStationCard=station;
  },
  clinicCloseStation(){this.clinicStationCard=null;}
};

export function clinicRadiusRing(point, radius) {
  if (!validPoint(point) || !Number.isFinite(radius) || radius <= 0) return [];
  const [lng,lat] = point.map(n => n * radians), angle = radius / earth;
  const ring = Array.from({length:64}, (_,i) => {
    const bearing = i * 2 * Math.PI / 64;
    const y = Math.asin(Math.sin(lat)*Math.cos(angle) + Math.cos(lat)*Math.sin(angle)*Math.cos(bearing));
    const x = lng + Math.atan2(Math.sin(bearing)*Math.sin(angle)*Math.cos(lat), Math.cos(angle)-Math.sin(lat)*Math.sin(y));
    return [x/radians, y/radians];
  });
  return [...ring, ring[0]];
}

// Location snapshots are replaced as whole arrays when their filter or shard changes.
function viewportRecords(points, [west,south,east,north]) {
  if (!points?.length || ![west,south,east,north].every(Number.isFinite)) return [];
  if ((tile(east)-tile(west)+1)*(tile(north)-tile(south)+1) > 1500) return points;
  let buckets = indexCache.get(points);
  if (!buckets) {
    buckets = new Map();
    for (const row of points) {
      if (!validPoint(row.coordinate)) continue;
      const key = tileKey(tile(row.coordinate[0]),tile(row.coordinate[1]));
      if (!buckets.has(key)) buckets.set(key,[]);
      buckets.get(key).push(row);
    }
    indexCache.set(points,buckets);
  }
  const rows = [];
  for (let x=tile(west); x<=tile(east); x++) for (let y=tile(south); y<=tile(north); y++) {
    const bucket = buckets.get(tileKey(x,y));
    if (bucket) rows.push(...bucket);
  }
  return rows;
}

export function clinicGroups(points, {width,height,bounds,project,near=false,selectedPoint}) {
  const cells = new Map(), size = near ? 27 : 54;
  for (const row of viewportRecords(points,bounds)) {
    if (!isFieldFacility(row) || !validPoint(row.coordinate)) continue;
    const p = project(row.coordinate);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
    const key = tileKey(Math.floor(p.x/size),Math.floor(p.y/size));
    if (!cells.has(key)) cells.set(key,{rows:[], sum:[0,0], same:true});
    const cell = cells.get(key);
    if (cell.rows.length) cell.same &&= cell.rows[0].coordinate.every((v,i)=>v === row.coordinate[i]);
    cell.rows.push(row); cell.sum[0] += row.coordinate[0]; cell.sum[1] += row.coordinate[1];
  }
  return [...cells.values()].map(({rows,sum,same})=>{
    const count = rows.length, type = rows[0].kind;
    const {symbol,style} = clinicMarkers[type];
    const kind = type === 'pharmacy' ? '약국' : CLINIC_KINDS[type];
    const mixed = count > 1 && rows.some(row=>row.kind !== rows[0].kind);
    const zoomable = count > 1 && !same && !near;
    const previewLines = clinicPreviewLines(rows,3,selectedPoint);
    const preview = clinicPreviewText(previewLines);
    const label = count === 1 ? preview :
      (same ? '같은 좌표 ' : '주변 ') + (mixed ? '기관 ' : kind + ' ') + count + '곳' + (zoomable ? ' · 확대' : ' · 목록 보기');
    return {rows,coordinate:same ? rows[0].coordinate : sum.map(n=>n/count),zoomable,label,preview,previewLines,status:clinicGroupStatus(rows),newOpening:count===1 && previewLines[0].newOpening,
      style:mixed ? 'cluster' : style, symbol:count === 1 ? symbol : count > 99 ? '99+' : String(count)};
  });
}

function svgSymbol(coordinate, {attribute,style,symbol,label,preview,newOpening,status,selected=false}, view, project) {
  const [x,y] = project(...coordinate), scale = view.w / view.pixelWidth;
  const candidate = style === 'candidate';
  let shape = '<circle class="clinic-glyph" r="11"/>';
  if (candidate) shape = '<path class="clinic-glyph" d="M0 0Q-12 -13 -12 -20a12 12 0 1 1 24 0Q12 -13 0 0Z"/>';
  else if (style === 'pharmacy') shape = '<rect class="clinic-glyph" x="-10" y="-10" width="20" height="20" rx="4"/>';
  else if (style.endsWith('hospital')) shape = '<rect class="clinic-glyph" x="-13" y="-10" width="26" height="20" rx="6"/>';
  const previewAttribute = preview ? ' data-clinic-preview="'+escape(preview)+'"' : '';
  const title = preview && preview !== label ? label+'\n'+preview : label;
  return '<g class="clinic-map-symbol clinic-'+style+(selected?' is-selected':'')+(status?.closed?' is-closed':'')+'" '+attribute+previewAttribute+' role="button" tabindex="0" aria-label="'+escape(title)+'" transform="translate('+x+' '+y+') scale('+scale+')">' +
    '<title>'+escape(title)+'</title><circle class="clinic-hit-area" cy="'+(candidate ? -18 : 0)+'" r="17"/>'+
    (status?.recent?'<circle class="clinic-opening-ring" r="13"/>':'')+shape+
    (status?.mixed?'<circle class="clinic-closure-mark" r="4" cx="-9" cy="9"/>':'')+
    '<text aria-hidden="true" y="'+(candidate ? -19 : 0)+'">'+escape(symbol)+'</text>'+
    (newOpening ? '<g class="clinic-new-flag" aria-hidden="true" pointer-events="none"><rect x="3" y="-14" width="17" height="8" rx="3"/><text x="11.5" y="-10">NEW</text></g>' : '')+'</g>';
}

export function clinicSvg(state, view, projection) {
  if (!state?.active || !view?.w) return {markup:'',groups:[]};
  const width = view.pixelWidth, height = width * view.ratio, scale = width / view.w;
  const [west,north] = projection.toLL(view.x,view.y), [east,south] = projection.toLL(view.x+view.w,view.y+view.w*view.ratio);
  const groups = clinicGroups(state.points,{width,height,bounds:[west,south,east,north],near:scale>42,selectedPoint:state.selectedPoint,project:p=>{
    const [x,y] = projection.toXY(...p); return {x:(x-view.x)*scale,y:(y-view.y)*scale};
  }});
  const pins = (state.candidates || []).filter(c => validPoint(c.coordinate));
  const selected = pins.find(c=>c.id===state.activeCandidateId);
  const ring = selected ? clinicRadiusRing(selected.coordinate,state.radius) : [];
  const markup = ring.length ? '<polygon class="clinic-radius" pointer-events="none" points="'+ring.map(p=>projection.toXY(...p).join(',')).join(' ')+'"/>' : '';
  const facilities = groups.map((g,i)=>svgSymbol(g.coordinate,{...g,attribute:'data-clinic-group="'+i+'"'},view,projection.toXY));
  const candidates = pins.map(c=>svgSymbol(c.coordinate,{style:'candidate',symbol:c.id,label:'후보 '+c.id+' · '+c.name,selected:c.id===state.activeCandidateId,attribute:'data-clinic-candidate="'+escape(c.id)+'"'},view,projection.toXY));
  const subway=metroSvg(state.transit,view,projection);
  return {markup:markup + subway.routes + facilities.join('') + subway.stops + candidates.join(''),groups};
}

export function clinicEventPoint(event, view, projection) {
  if (!view || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const x = view.x + (event.clientX-rect.left)*view.w/rect.width;
  const y = view.y + (event.clientY-rect.top)*view.w*view.ratio/rect.height;
  return projection.toLL(x,y);
}

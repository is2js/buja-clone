import { createMetricScale } from './map-metrics.js';
import { clinicSvg, clinicEventPoint } from './clinic-map.js';
import { catchmentSvg, catchmentGroups } from './clinic-catchment-overlay.js';
import { createDongBoundary } from './dong-boundary.js';
import { SVG_UNITS_PER_DEGREE, SVG_WORLD_WIDTH, toXY, toLL } from './map-projection.js';
const RATIO = 1.3;
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const viewRatio = view => Number.isFinite(view?.ratio) && view.ratio > 0 ? view.ratio : RATIO;
export const viewPixelWidth = view => Number.isFinite(view?.pixelWidth) && view.pixelWidth > 0 ? view.pixelWidth : 440;
const scaleWidth = view => view.w * 440 / viewPixelWidth(view);
const viewport = dimensions => ({
  ratio: Number.isFinite(dimensions?.width) && dimensions.width > 0 && Number.isFinite(dimensions?.height) && dimensions.height > 0 ? dimensions.height / dimensions.width : viewRatio(dimensions),
  pixelWidth: Number.isFinite(dimensions?.width) && dimensions.width > 0 ? dimensions.width : viewPixelWidth(dimensions),
});
export function fitMapBounds([x, y, w, h], padding = .08, dimensions) {
  const {ratio,pixelWidth}=viewport(dimensions), width=Math.max(w,h/ratio)*(1+padding*2);
  return {x:x+w/2-width/2,y:y+h/2-width*ratio/2,w:width,ratio,pixelWidth};
}
/** Resize without changing the geographic centre or map units per screen pixel. */
export function resizeMapView(view, dimensions) {
  if (!view || !(view.w > 0)) return view;
  const {ratio,pixelWidth}=viewport(dimensions), w=view.w*pixelWidth/viewPixelWidth(view);
  return {...view,x:view.x+view.w/2-w/2,y:view.y+view.w*viewRatio(view)/2-w*ratio/2,w,ratio,pixelWidth};
}
/** Keep the map point under a normalized screen anchor in place while zooming. */
export function zoomMapView(view,factor,anchor={x:.5,y:.5}) {
  if (!view || !(view.w > 0) || !Number.isFinite(factor) || factor <= 0) return view;
  const ratio=viewRatio(view), pixelWidth=viewPixelWidth(view), multiplier=pixelWidth/440;
  const w=Math.max(1.5*multiplier,Math.min(7500*multiplier,view.w*factor));
  return {...view,x:view.x+(view.w-w)*anchor.x,y:view.y+(view.w-w)*ratio*anchor.y,w,ratio,pixelWidth};
}
// Expose the shared projection and viewport helpers to 3D and walking overlays.
export const mapProjection = {toXY,toLL,ratio:RATIO,viewRatio,viewPixelWidth};
export function selectedMapRegion(data, dongCode, districtCode) {
  const code=dongCode || districtCode;
  return code ? data?.legalByCode?.[code] || data?.regions?.[code] || null : null;
}
export const hasMapSelectionScore = region => Number.isFinite(region?.score) && Boolean(region?.scoreInfo);
export function mapRegionActionLabel(region) {
  return region ? `${region.name} ${hasMapSelectionScore(region) ? '부분 점수·정보 보기' : '정보 보기'}` : '';
}
// The published boundaries use absolute M, relative l and z commands.
// Compute bounds when the map's SVG element is not available for getBBox().
function pathBounds(path) {
  const tokens = path?.match(/[MLZmlz]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi);
  if (!tokens) return null;
  let i = 0, command = '', x = 0, y = 0, startX = 0, startY = 0;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  while (i < tokens.length) {
    if (/^[MLZmlz]$/.test(tokens[i])) {
      command = tokens[i++];
      if (command === 'z' || command === 'Z') { x = startX; y = startY; command = ''; continue; }
    }
    if (!command || i + 1 >= tokens.length || /^[MLZmlz]$/.test(tokens[i]) || /^[MLZmlz]$/.test(tokens[i + 1])) return null;
    const a = Number(tokens[i++]), b = Number(tokens[i++]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    x = command === 'm' || command === 'l' ? x + a : a;
    y = command === 'm' || command === 'l' ? y + b : b;
    if (command === 'M' || command === 'm') { startX = x; startY = y; command = command === 'M' ? 'L' : 'l'; }
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return Number.isFinite(left) && right > left && bottom > top ? [left, top, right - left, bottom - top] : null;
}
export function visibleMapTiles(view, provider = 'osm', overview = false) {
  if (!overview && scaleWidth(view) > 160) return [];
  // EPSG:3857 raster tiles are mapped into the boundary dataset's local projection.
  // Limit requests to tiles visible in the current view; never prefetch or bulk-download.
  const z = Math.max(overview ? 1 : 7, Math.min(17, Math.ceil(Math.log2(SVG_WORLD_WIDTH * viewPixelWidth(view) / (256 * view.w)) - .25)));
  const n = 2 ** z;
  const tx = lon => Math.floor((lon + 180) / 360 * n);
  const ty = lat => Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
  const lonAt = x => x / n * 360 - 180;
  const latAt = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const [west, north] = toLL(view.x, view.y);
  const [east, south] = toLL(view.x + view.w, view.y + view.w * viewRatio(view));
  const minX = Math.max(0, tx(west)), maxX = Math.min(n - 1, tx(east));
  const minY = Math.max(0, ty(north)), maxY = Math.min(n - 1, ty(south));
  const tiles = [];
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
    const [left, top] = toXY(lonAt(x), latAt(y));
    const [right, bottom] = toXY(lonAt(x + 1), latAt(y + 1));
    const osm = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    const base = import.meta.env?.BASE_URL || '/';
    const primary = provider === 'vworld' ? `${base}api/vworld/tiles/${z}/${x}/${y}.png` : osm;
    // Neighbouring tiles share the projected edge. Padding in map units would
    // stretch streets away from the boundaries by more screen pixels at each zoom.
    tiles.push({href:primary, fallback:provider === 'vworld' ? osm : null,
      x:left, y:top, width:right-left, height:bottom-top});
  }
  return tiles;
}

export function tileMarkup(view, provider = 'osm') {
  return visibleMapTiles(view, provider).map(tile => {
    const fallback = tile.fallback ? ` data-vworld-fallback="${tile.fallback}"` : '';
    return `<image href="${tile.href}"${fallback} x="${tile.x}" y="${tile.y}" width="${tile.width}" height="${tile.height}" preserveAspectRatio="none"/>`;
  }).join('');
}
function routeMarkup(data, view, detailedView) {
  const inView = p => p[0] >= view.x && p[0] <= view.x + view.w && p[1] >= view.y && p[1] <= view.y + view.w * viewRatio(view);
  const routes = data.routes || [], lines = [], markers = [], labels = [];
  for (const route of routes) {
    const stations = new Map((route.stations || []).map(st => [st.id, st]));
    const xy = st => Array.isArray(st?.coordinate) && st.coordinate.length === 2 && st.coordinate.every(Number.isFinite) ? toXY(st.coordinate[0], st.coordinate[1]) : null;
    const color = esc(route.color || '#687b95');
    for (const seg of route.segments || []) {
      const a = xy(stations.get(seg.from)), b = xy(stations.get(seg.to));
      if (!a || !b) continue;
      lines.push(`<path class="map-route${seg.status === '운행' ? '' : ' is-planned'}" stroke="${color}" d="M${a.join(',')}L${b.join(',')}"><title>${esc(route.name)} · ${esc(seg.status)} · 역 사이 직선 개략도</title></path>`);
    }
    for (const st of stations.values()) {
      const point = xy(st); if (!point || !inView(point)) continue;
      const radius = view.w / viewPixelWidth(view) * 4.5;
      const title = `${route.name} ${st.name} · ${st.status} · 역 위치는 상세 출처 확인`;
      const symbol = `<circle class="map-station" cx="${point[0]}" cy="${point[1]}" r="${radius}" stroke="${color}"/>`;
      const hitArea = detailedView ? `<circle cx="${point[0]}" cy="${point[1]}" r="${radius * 2.5}" fill="transparent"/>` : '';
      markers.push(`<g class="map-station-hit" data-gtx-route="${esc(route.id)}" data-gtx-station="${esc(st.id)}" tabindex="0" role="button" aria-label="${esc(title)}">${symbol}${hitArea}<title>${esc(title)}</title></g>`);
      if (scaleWidth(view) <= 800) labels.push(`<text class="map-station-label" x="${point[0]}" y="${point[1] - radius * 1.9}" font-size="${view.w / viewPixelWidth(view) * 10}" fill="${color}">${esc(st.name)}</text>`);
    }
  }
  return lines.join('') + labels.join('') + markers.join('');
}
// At neighborhood zoom, small text labels replace the large numbered circles.
// Close locations still share a selectable group and separate as the user zooms.
export function apartmentsMarkup(apartments, area, view) {
  if (!view || !(view.w > 0) || scaleWidth(view) > 160) return {markup:'', groups:{}};
  const buckets = new Map(), groups = {};
  const cellX = view.w * 105 / viewPixelWidth(view), cellY = view.w * 32 / viewPixelWidth(view);
  for (const apt of apartments || []) {
    if (!apt || apt.area !== area || !Array.isArray(apt.coordinate) || apt.coordinate.length !== 2 || !apt.coordinate.every(Number.isFinite)) continue;
    if (!apt.sample && apt.locationVerified !== true) continue;
    const point = toXY(apt.coordinate[0], apt.coordinate[1]);
    if (point[0] < view.x || point[0] > view.x + view.w || point[1] < view.y || point[1] > view.y + view.w * viewRatio(view)) continue;
    const key = `${Math.floor((point[0] - view.x) / cellX)}:${Math.floor((point[1] - view.y) / cellY)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ apt, point });
  }
  const markers = [], occupied = [];
  let index = 0;
  for (const entries of buckets.values()) {
    const x = entries.reduce((sum, e) => sum + e.point[0], 0) / entries.length;
    const y = entries.reduce((sum, e) => sum + e.point[1], 0) / entries.length;
    const isSample = entries.some(e => e.apt.sample), first = entries[0].apt;
    const name = String(first.name || '이름 미상');
    const visible = `${[...name].slice(0,11).join('')}${[...name].length > 11 ? '…' : ''}${entries.length > 1 ? ' 외' : ''}${isSample ? ' (예시)' : ''}`;
    const font = view.w / viewPixelWidth(view) * 10, width = Math.max(font * 4, Math.min(cellX * .9, font * ([...visible].length * .95 + 1.5)));
    const rect = {left:x-width/2, right:x+width/2, top:y-font*1.05, bottom:y+font*.65};
    // Avoid labels from neighboring cells colliding. The omitted group becomes
    // individually reachable by zooming in; its source record remains intact.
    if (occupied.some(q => rect.left < q.right && rect.right > q.left && rect.top < q.bottom && rect.bottom > q.top)) continue;
    occupied.push(rect);
    const groupId = String(index++); groups[groupId] = entries.map(e => e.apt);
    const title = entries.length === 1 ? `${name}${isSample ? ' · 가상 예시' : ''}` : `${name} 외 공동주택 자료 ${entries.length-1}건${isSample ? ' · 가상 예시' : ''}`;
    markers.push(`<g class="map-apartment-hit" data-apartment-group="${groupId}" tabindex="0" role="button" aria-label="${esc(title)}"><rect class="map-apartment-hitbox" x="${rect.left}" y="${rect.top}" width="${rect.right-rect.left}" height="${rect.bottom-rect.top}"/><text class="map-apartment-label${isSample ? ' is-sample' : ''}" x="${x}" y="${y}" font-size="${font}">${esc(visible)}</text><title>${esc(title)}</title></g>`);
  }
  return { markup:markers.join(''), groups };
}
// Deliberately illustrative contour overlays, never actual measured slopes.
function sampleTerrainMarkup(data, area, view) {
  const hills = (data.sampleTerrain?.hills || []).filter(h => h.sample === true && h.area === area && Array.isArray(h.center) && h.center.length === 2 && h.center.every(Number.isFinite) && Number.isFinite(h.radiusMeters) && h.radiusMeters > 0);
  const markup = hills.map(h => {
    const [x,y] = toXY(...h.center), r = h.radiusMeters / 111000 * SVG_UNITS_PER_DEGREE;
    if (x + r < view.x || x - r > view.x + view.w || y + r < view.y || y - r > view.y + view.w * viewRatio(view)) return '';
    return `<g class="map-sample-terrain" aria-hidden="true">${[1,.72,.43].map(f => `<ellipse cx="${x}" cy="${y}" rx="${r*f}" ry="${r*f*.68}"/>`).join('')}</g>`;
  }).join('');
  return {markup, count:hills.length};
}
function boxInView(box, view) {
  return !box || (box[0] <= view.x + view.w && box[0] + box[2] >= view.x &&
    box[1] <= view.y + view.w * viewRatio(view) && box[1] + box[3] >= view.y);
}

function labelMarkup(labels, view) {
  const unit = view.w / viewPixelWidth(view), boxes = [], out = [];
  for (const {name, center, priority, code, city} of labels.sort((a,b) => b.priority - a.priority)) {
    if (!name || !center || !boxInView([center[0],center[1],0,0], view)) continue;
    const [x,y] = center, font = unit * (priority >= 2 ? 11 : 12);
    const width = [...name].length * font, height = font * 1.4;
    const bounds = {left:x-width/2-unit*2, right:x+width/2+unit*2, top:y-height/2, bottom:y+height/2};
    if (boxes.some(other => bounds.left < other.right && bounds.right > other.left && bounds.top < other.bottom && bounds.bottom > other.top)) continue;
    boxes.push(bounds);
    // Give the name its own target: geometric centres can fall in a neighbouring polygon.
    const target = city ? `data-city="${esc(city)}"` : `data-code="${esc(code)}"`;
    out.push(`<g class="map-region-label" ${target}><rect x="${bounds.left}" y="${bounds.top}" width="${bounds.right-bounds.left}" height="${height}" fill="transparent"/><text class="map-label${priority === 3 ? ' is-selected' : ''}" x="${x}" y="${y}" font-size="${font}">${esc(name)}</text></g>`);
  }
  return out.join('');
}

function boundaryMarkup(data, area, view, areaRegions, legal, scale, {selectedCity,selectedGu,selectedDong}, streetView) {
  const regionButton = streetView ? 'aria-hidden="true"' : 'role="button" tabindex="0"';
  const {geo} = data, districts = [], cities = new Map(), labels = [];
  const context = [], passive = [], parents = [], children = [], outlines = [];
  for (const [code, district] of Object.entries(geo.gu)) {
    if (!boxInView(district.b, view)) continue;
    if (district.s !== area) {
      context.push(`<path class="map-context" data-sido="${esc(district.s)}" fill-rule="evenodd" d="${district.d}"/>`);
      continue;
    }
    districts.push([code,district]);
    const name = data.regions?.[code]?.name || district.n;
    const cityCode = code.slice(0,4);
    // In Gyeonggi the city is the first map target, just as in the category row.
    if (area === '41' && cityCode !== selectedCity && code !== selectedGu) {
      if (!cities.has(cityCode)) cities.set(cityCode, {name:name.replace(/^(.+?시)\s*.+구$/, '$1'), paths:[], centers:[]});
      const city = cities.get(cityCode);
      city.paths.push(district.d);
      if (district.c) city.centers.push(district.c);
      continue;
    }
    const title = `${name} 선택`;
    parents.push(`<path class="map-gu map-district-hit" data-code="${esc(code)}" ${regionButton} aria-label="${esc(title)}" fill-rule="evenodd" d="${district.d}"><title>${esc(title)}</title></path>`);
    if (code === selectedGu) {
      outlines.push(`<path class="map-gu is-focus" d="${district.d}"/>`);
    } else {
      const shortName = area === '41' ? name.replace(/^.+?시\s*(.+구)$/, '$1') : name;
      labels.push({name:shortName, center:district.c, priority:0, code});
    }
  }
  for (const [code,city] of cities) {
    const title = `${city.name} 선택`;
    parents.push(`<path class="map-gu map-city-hit" data-city="${code}" ${regionButton} aria-label="${esc(title)}" fill-rule="evenodd" d="${city.paths.join(' ')}"><title>${esc(title)}</title></path>`);
    if (city.centers.length) {
      const center = [0,1].map(axis => city.centers.reduce((sum,p) => sum+p[axis],0) / city.centers.length);
      labels.push({name:city.name,center,priority:0,city:code});
    }
  }

  const addDong = (code, parent, name, path, center, region) => {
    const selected = code === selectedDong, selectable = parent === selectedGu;
    const title = `${name} · ${legal ? '법정동' : '행정동'} 선택`;
    const hit = selectable ? `data-code="${esc(code)}" ${regionButton} aria-label="${esc(title)}"` : 'aria-hidden="true"';
    const classes = `map-dong${selectable ? ' in-focus' : ' map-paint-only'}${selected ? ' is-selected' : ''}`;
    const markup = `<path class="${classes}" ${hit} fill="${scale.color(region)}" fill-rule="evenodd" d="${path}">${selectable ? `<title>${esc(title)}</title>` : ''}</path>`;
    if (selectable) {
      children.push(markup);
      labels.push({name,center,priority:selected ? 3 : 2,code});
      if (selected) outlines.push(`<path class="map-selected-outline" d="${path}"/>`);
    } else {
      passive.push(markup);
    }
  };
  if (legal) {
    for (const region of areaRegions) {
      if (!region.path || !boxInView(region.bbox,view)) continue;
      const labelPoint = region.guCode === selectedGu ? createDongBoundary(region,geo)?.labelPoint : null;
      addDong(region.code,region.guCode,region.name,region.path,labelPoint,region);
    }
  } else {
    const visibleDistricts = new Set(districts.map(([code]) => code));
    for (const region of areaRegions) {
      const dong = geo.dong[region.code];
      if (dong && visibleDistricts.has(dong.g)) addDong(region.code,dong.g,dong.n,dong.d,dong.c,region);
    }
  }
  // Parent targets sit below selectable children, including in gaps in the older legal geometry.
  const regions = context.join('') + passive.join('') + parents.join('') + children.join('') + `<g aria-hidden="true" pointer-events="none">${outlines.join('')}</g>`;
  return {regions, labels:labelMarkup(labels,view)};
}

// Spread into an Alpine component. data.geo is the shared boundary JSON.
export function createMapController() {
  return {
    mapMarkup: '', mapLegend: {lo:'',hi:'',swatches:[],note:''}, mapView: null, mapRenderedArea: null, mapGtx: true, mapTileVisible: false,
    mapBaseProvider: 'osm', mapBaseError: '', showBoundaryOverlay: true,
    clinicMarkerGroups:[],
    selectedGtx: null,
    mapApartments: true, mapSampleApartments: false, mapApartmentGroups: {}, selectedApartment: null, selectedApartmentGroup: null,
    mapTerrain: false, mapTerrainAvailable: 0,
    fitMapBounds(box,padding=.08) { return fitMapBounds(box,padding,this.mapDimensions || this.mapView); },
    canCompareBoundaries() {
      return this.mapDataMode === 'real' && (this.mapDisplay === '3d' || this.mapTileVisible);
    },
    toggleBoundaryOverlay() {
      if (!this.canCompareBoundaries()) return;
      this.showBoundaryOverlay = !this.showBoundaryOverlay;
      this.renderMap();
    },
    isClinicStreetView() {
      if (!this.clinicActive || !this.clinicPilot || this.mapDataMode !== 'real') return false;
      // At zoom 14, 3D starts showing individual footprints. Use the same scale
      // for the SVG, independently of the device or expanded map width.
      const streetUnitsPerPixel = SVG_WORLD_WIDTH / (512 * 2 ** 14);
      return Boolean(this.selectedDong || (this.mapView && this.mapView.w / viewPixelWidth(this.mapView) <= streetUnitsPerPixel));
    },
    dismissClinicMapSelection() {
      const keepView = Boolean(this.clinicPinned || this.clinicStationCard || this.isClinicStreetView());
      this.clinicDismiss();
      return keepView;
    },
    renderMap() {
      const data = this.data, geo = data?.geo;
      if (!geo || !geo.sido[this.area]) { this.mapMarkup = '<div class="map-loading">지도를 불러오는 중입니다.</div>'; return; }
      if (!this.mapView || this.mapRenderedArea !== this.area) {
        this.mapView = this.fitMapBounds(geo.sido[this.area].b, .04);
        this.mapRenderedArea = this.area;
      }
      const dimensions = viewport(this.mapDimensions || this.mapView);
      if (viewRatio(this.mapView) !== dimensions.ratio || viewPixelWidth(this.mapView) !== dimensions.pixelWidth || !this.mapView.ratio || !this.mapView.pixelWidth) this.mapView = resizeMapView(this.mapView,this.mapDimensions || this.mapView);
      const view = this.mapView, area = this.area;
      const regions = data.regions || data.byCode || {};
      this.mapTileVisible = scaleWidth(view) <= 160;
      const legal = this.boundaryMode === 'legal';
      const areaRegions = legal
        ? this.areaLegalDongs || (data.legalRegions || []).filter(region => region.area === area)
        : this.areaDongs || Object.values(regions).filter(region => region.kind === 'dong' && region.area === area);
      const scale = createMetricScale({ metric:this.metric, regions:areaRegions, area, kind:legal ? 'legal' : 'dong' });
      this.mapLegend = {lo:scale.lo, hi:scale.hi, swatches:scale.swatches, note:scale.note};
      const streetView = this.isClinicStreetView();
      const showRegions = this.showBoundaryOverlay || !this.canCompareBoundaries();
      const boundaries = showRegions ? boundaryMarkup(data, area, view, areaRegions, legal, scale, this, streetView) : {regions:'', labels:''};
      const boundaryLevel = this.selectedDong ? 'dong' : this.selectedGu ? 'gu' : 'overview';
      const tiles = tileMarkup(view, this.mapBaseProvider);
      const detailedView = this.mapTileVisible || Boolean(this.selectedGu);
      const routes = this.mapGtx ? routeMarkup(data, view, detailedView) : '';
      const locations = this.mapDataMode === 'sample' ? (this.mapSampleApartments && data.apartments) : (this.mapApartments && data.actualApartments);
      const apartments = apartmentsMarkup(locations || [], area, view);
      const terrain = this.mapTerrain && this.mapDataMode === 'sample' ? sampleTerrainMarkup(data, area, view) : {markup:'', count:0};
      this.mapTerrainAvailable = terrain.count;
      this.mapApartmentGroups = apartments.groups;
      const attribution = this.mapBaseProvider === 'vworld' ? '© 국토교통부 브이월드 · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap 기여자</a>' : '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap 기여자</a>';
      const footprints = this.selectedDong && this.mapDisplay === '2d' && this.mapDataMode === 'real' && this.dongBuildingsEnabled
        ? this.dongBuildingMarkup || '' : '';
      const clinic = this.mapDataMode !== 'sample' && this.mapDisplay !== '3d' && this.clinicActive
        ? clinicSvg(this.clinicMapState, view, mapProjection) : {markup:'', groups:[]};
      this.clinicMarkerGroups = Object.freeze(clinic.groups);
      if (this.clinicCatchment && this.clinicMapState?.active && this.mapDisplay !== '3d') {
        clinic.markup = catchmentSvg(this.clinicCatchment,view,mapProjection) + clinic.markup;
      }
      this.mapMarkup = `<svg class="region-map${streetView ? ' clinic-street-map' : ''}${tiles ? ' has-tiles' : ''}" data-boundary-level="${boundaryLevel}" viewBox="${view.x} ${view.y} ${view.w} ${view.w * viewRatio(view)}" role="group" aria-label="${esc(geo.sido[area].n)} ${legal ? '법정동' : '행정동'} 지도"><rect x="${view.x}" y="${view.y}" width="${view.w}" height="${view.w * viewRatio(view)}" fill="#edf1f5"/><g class="map-tiles" aria-hidden="true">${tiles}</g><g class="region-boundaries">${boundaries.regions}</g><g>${terrain.markup}</g><g class="dong-building-layer">${footprints}</g><g>${routes}</g><g>${apartments.markup}</g><g class="region-names" aria-hidden="true">${boundaries.labels}</g>${clinic.markup}</svg>${tiles ? `<div class="map-attribution">${attribution}</div>` : ''}`;
    },
    onMapImageError(event) {
      const image = event?.target;
      const fallback = image?.dataset?.vworldFallback;
      if (!fallback) return;
      delete image.dataset.vworldFallback;
      image.setAttribute('href', fallback);
      this.mapBaseError = '일부 브이월드 배경을 불러오지 못해 OpenStreetMap으로 대체했습니다.';
    },
    resetMap() { this.query = ''; this.mapView = null; this.selectedGu = ''; this.selectedCity = ''; this.selectedDong = ''; this.renderMap(); },
    zoomMap(factor) {
      if (!this.mapView) return;
      this.mapView = zoomMapView(this.mapView,factor);
      this.renderMap();
    },
    zoomIn() { this.zoomMap(.65); },
    zoomOut() { this.zoomMap(1.55); },
    focusGuGroup(codes) {
      const boxes = codes.map(code => this.data?.geo?.gu?.[code]?.b).filter(Boolean);
      if (!boxes.length) return;
      const left = Math.min(...boxes.map(b => b[0])), top = Math.min(...boxes.map(b => b[1]));
      const right = Math.max(...boxes.map(b => b[0] + b[2])), bottom = Math.max(...boxes.map(b => b[1] + b[3]));
      this.selectedGu = ''; this.selectedDong = ''; this.mapView = this.fitMapBounds([left, top, right - left, bottom - top], .16);
      this.mapRenderedArea = this.area; this.renderMap();
    },
    focusGu(code) {
      const box = this.data?.geo?.gu?.[code]?.b;
      if (!box) return;
      this.selectedGu = code; this.selectedDong = ''; this.selectedCity = this.area === '41' ? code.slice(0, 4) : ''; this.mapView = this.fitMapBounds(box, .16); this.mapRenderedArea = this.area; this.renderMap();
    },
    focusDong(code) {
      if (code?.startsWith('legal:')) {
        const region = this.data?.legalByCode?.[code];
        if (!region) return;
        this.selectedGu = region.guCode; this.selectedDong = code;
        this.selectedCity = this.area === '41' ? region.guCode.slice(0, 4) : '';
        if (!region.bbox || !region.path) {
          const parent = this.data.geo.gu[region.guCode];
          if (parent?.b) this.mapView = this.fitMapBounds(parent.b, .16);
          this.legalWarning = `${region.name} 법정동 경계는 확보되지 않아 상위 지역만 표시합니다.`;
        } else {
          this.mapView = this.fitMapBounds(region.bbox, .16);
          this.legalWarning = '';
        }
        this.mapRenderedArea = this.area; this.renderMap(); return;
      }
      const dong = this.data?.geo?.dong?.[code];
      if (!dong) return;
      // The source stores only SVG paths and centres, so measure the rendered path
      // to keep every part of even large or multi-polygon regions in view.
      const path = this.$refs?.mapSurface?.querySelector(`.map-dong[data-code="${code}"]`);
      let box = null;
      try {
        const bounds = path?.getBBox();
        if (bounds && bounds.width > 0 && bounds.height > 0) box = [bounds.x, bounds.y, bounds.width, bounds.height];
      } catch { /* Parse the stored boundary if the SVG is not laid out yet. */ }
      if (!box) box = pathBounds(dong.d);
      if (!box) return;
      this.selectedGu = dong.g;
      this.selectedCity = this.area === '41' ? dong.g.slice(0, 4) : '';
      this.selectedDong = code;
      this.mapView = this.fitMapBounds(box, .16);
      this.mapRenderedArea = this.area;
      this.renderMap();
    },
    selectMapRegion(region) {
      if (!region) return;
      const focus=()=>{
        this.query='';
        this.clearCategoryDetails?.();
        this.selectedGtx=null;
        if (region.kind==='legal') this.boundaryMode='legal';
        else if (region.kind==='dong') this.boundaryMode='admin';
        // Map selection changes the viewport only. Details are an explicit action.
        if (region.kind==='dong' || region.kind==='legal') this.focusDong(region.code);
        else if (region.kind==='gu') this.focusGu(region.code);
      };
      if (region.area!==this.area) {this.area=region.area;this.$nextTick(focus);}
      else focus();
    },
    toggleTerrain() { this.mapTerrain = !this.mapTerrain; this.renderMap(); },
    toggleApartments() { this.mapApartments = !this.mapApartments; if (!this.mapApartments) { this.selectedApartment = null; this.selectedApartmentGroup = null; } this.renderMap(); },
    toggleSampleApartments() { this.mapSampleApartments = !this.mapSampleApartments; if (!this.mapSampleApartments) { this.selectedApartment = null; this.selectedApartmentGroup = null; } this.renderMap(); },
    toggleGtx() { this.mapGtx = !this.mapGtx; if (!this.mapGtx) this.selectedGtx = null; this.renderMap(); },
    onClinicMapHover(event) {
      if (!this.clinicActive || this.clinicPicking || this.walkPicking || (this.mapDidDrag && this.mapDrag)) return;
      if (event.pointerType && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      const marker = event.target.closest?.('[data-clinic-group]');
      if (!marker || marker === event.relatedTarget?.closest?.('[data-clinic-group]')) return;
      if (event.type === 'pointerout' || event.type === 'focusout') { this.clinicViewFacilities?.([],false); return; }
      const group = this.clinicMarkerGroups[marker.dataset.clinicGroup];
      if (group && !group.zoomable) this.clinicViewFacilities?.(group.rows,false);
    },
    onMapClick(event) {
      if (this.mapDidDrag) { this.mapDidDrag = false; return; }
      let keepClinicView = false;
      if (this.clinicActive && this.mapDataMode !== 'sample' && !this.walkPicking) {
        const marker = event.target.closest('[data-clinic-group]');
        const group = marker && this.clinicMarkerGroups[marker.dataset.clinicGroup];
        const pin = event.target.closest('[data-clinic-candidate]');
        if (this.clinicPicking) {
          if (event.target.closest('a')) return;
          const point = clinicEventPoint(event,this.mapView,mapProjection) ||
            (group && !group.zoomable && group.rows.length===1 ? group.rows[0].coordinate : null);
          if (point) this.clinicPickPoint?.(point);
          return;
        }
        if (pin) { this.clinicSelectCandidate?.(pin.dataset.clinicCandidate); return; }
        const apartmentPin=event.target.closest('[data-catchment-pin]');
        if(apartmentPin) {
          this.clinicInspectApartments?.(catchmentGroups(this.clinicCatchment)[Number(apartmentPin.dataset.catchmentPin)]);
          return;
        }
        const stationId = event.target.closest('[data-clinic-metro]')?.dataset.clinicMetro;
        if (stationId) {
          const station=this.clinicMapState?.transit?.stations.find(s=>String(s.id)===stationId);
          if (station) this.clinicOpenStation(station);
          return;
        }
        if (group) {
          this.selectedApartment = null; this.selectedApartmentGroup = null; this.selectedGtx = null;
          if (this.dongBuildingInfo) this.closeDongBuilding();
          if (group.zoomable) {
            const [x,y] = toXY(...group.coordinate), next = zoomMapView(this.mapView,.38);
            this.mapView = {...next,x:x-next.w/2,y:y-next.w*viewRatio(next)/2};
            this.clinicDismiss(); this.renderMap();
          } else this.clinicViewFacilities?.(group.rows,true);
          return;
        }
        keepClinicView = this.dismissClinicMapSelection();
      }
      const building = event.target.closest('[data-dong-building]');
      if (building) {
        this.selectedApartmentGroup = null;
        this.selectedApartment = null;
        this.selectedGtx = null;
        this.pickDongBuilding(building.dataset.dongBuilding);
        return;
      }
      if (this.dongBuildingInfo) this.closeDongBuilding();
      const apartment = event.target.closest('[data-apartment-group]');
      if (apartment) {
        const items = this.mapApartmentGroups[apartment.dataset.apartmentGroup] || [];
        if (items.length === 1) {
          this.selectedGtx = null; this.selectedApartmentGroup = null; this.selectedApartment = items[0];
        } else if (items.length > 1) {
          // Exact coordinate duplicates cannot be separated by zooming.
          if (items.every(item => item.coordinate[0] === items[0].coordinate[0] && item.coordinate[1] === items[0].coordinate[1])) { this.selectedApartmentGroup = items; return; }
          // Zoom clusters into their center; at maximum zoom offer the list instead.
          const points = items.map(item => toXY(item.coordinate[0], item.coordinate[1]));
          const minimum = 1.5 * viewPixelWidth(this.mapView) / 440, width = Math.max(minimum, this.mapView.w * .35);
          if (this.mapView.w <= minimum || width === this.mapView.w) { this.selectedApartmentGroup = items; return; }
          const x = points.reduce((sum,p) => sum+p[0],0) / points.length, y = points.reduce((sum,p) => sum+p[1],0) / points.length;
          this.mapView = {...this.mapView,x:x-width/2,y:y-width*viewRatio(this.mapView)/2,w:width};
          this.renderMap();
        }
        return;
      }
      const station = event.target.closest('[data-gtx-station]');
      if (station) {
        const route = this.data.routes.find(r => r.id === station.dataset.gtxRoute);
        const item = route?.stations.find(s => s.id === station.dataset.gtxStation);
        if (route && item) this.selectedGtx = {route, station:item};
        return;
      }
      if (keepClinicView) return;
      const cityCode = event.target.closest('[data-city]')?.dataset.city;
      if (cityCode) {
        const city = this.gyeonggiCities?.find(item => item.code === cityCode);
        if (city && this.selectedCity !== city.code) {
          this.selectedGtx = null;
          this.selectCity(city);
        }
        return;
      }
      const el = event.target.closest('[data-code], [data-sido]');
      if (!el) return;
      this.query = '';
      if (el.dataset.code) {
        const region = this.data.regions?.[el.dataset.code] || this.data.legalByCode?.[el.dataset.code];
        if (region) this.selectMapRegion(region);
      } else if (el.dataset.sido && this.data.geo.sido[el.dataset.sido]) {
        this.area = el.dataset.sido; this.selectedGu = ''; this.mapView = null; this.renderMap();
      }
    },
    ...createMapNavigation(),
  };
}

// Share drag, touch pinch and cursor-anchored zoom with the field guide.
export function createMapNavigation(zoomView = zoomMapView, {rightDrag=false} = {}) {
  return {
    mapDrag: null, mapPointers: {}, mapDidDrag: false,
    onMapPointerDown(event) {
      const secondary = rightDrag && event.pointerType === 'mouse' && event.button === 2;
      if (!this.mapView || (event.button !== undefined && event.button !== 0 && !secondary)) return;
      if (!Object.keys(this.mapPointers).length) this.mapDidDrag = false;
      this.mapPointers[event.pointerId ?? 0] = {x:event.clientX,y:event.clientY};
      this.beginMapGesture(event.currentTarget);
      if (secondary) {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        event.preventDefault();
      }
      if (Object.keys(this.mapPointers).length > 1) {
        this.mapDidDrag = true;
        for (const id of Object.keys(this.mapPointers)) event.currentTarget.setPointerCapture?.(Number(id));
        event.preventDefault?.();
      }
    },
    beginMapGesture(target) {
      const points=Object.entries(this.mapPointers).slice(0,2).map(([id,point])=>({id,...point}));
      if (!points.length || !this.mapView) {this.mapDrag=null;return;}
      const rect=target.getBoundingClientRect();
      this.mapDrag = {points,view:{...this.mapView},rect:{left:rect.left,top:rect.top,width:rect.width,height:rect.height}};
    },
    onMapPointerMove(event) {
      const id=event.pointerId ?? 0;
      if (!this.mapPointers[id] || !this.mapDrag || !this.mapView) return;
      this.mapPointers[id]={x:event.clientX,y:event.clientY};
      const {points,view,rect}=this.mapDrag;
      if (!(rect.width > 0) || !(rect.height > 0)) return;
      const current=points.map(p=>this.mapPointers[p.id]);
      if(current.some(p=>!p)) return;
      const centre=ps=>({x:ps.reduce((n,p)=>n+p.x,0)/ps.length,y:ps.reduce((n,p)=>n+p.y,0)/ps.length});
      const start=centre(points),now=centre(current), dx=now.x-start.x,dy=now.y-start.y;
      if (points.length === 1 && Math.hypot(dx,dy)<4 && !this.mapDidDrag) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      this.mapDidDrag = true;
      event.preventDefault?.();
      let next={...view};
      if(points.length===2) {
        const distance=ps=>Math.hypot(ps[1].x-ps[0].x,ps[1].y-ps[0].y);
        const before=distance(points),after=distance(current);
        if(before>0 && after>0) next=zoomView(view,before/after,{x:(start.x-rect.left)/rect.width,y:(start.y-rect.top)/rect.height});
      }
      this.mapView={...next,x:next.x-dx*next.w/rect.width,y:next.y-dy*next.w*viewRatio(next)/rect.height};
      this.renderMap();
    },
    onMapPointerUp(event) {
      if (!event) {this.mapPointers={};this.mapDrag=null;return;}
      const id=event.pointerId ?? 0;
      if (!this.mapPointers[id]) return;
      delete this.mapPointers[id];
      this.beginMapGesture(event.currentTarget);
      if(event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture?.(event.pointerId);
    },
    onMapPointerCancel(event) {
      if(!event) {this.mapPointers={};this.mapDrag=null;this.mapDidDrag=true;return;}
      if(!this.mapPointers[event.pointerId ?? 0]) return;
      this.mapDidDrag=true;
      this.onMapPointerUp(event);
    },
    onMapWheel(event) {
      event.preventDefault();
      if(!this.mapView || !Number.isFinite(event.deltaY) || event.deltaY===0) return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(!(rect.width>0) || !(rect.height>0)) return;
      const anchor={x:Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))};
      this.mapView=zoomView(this.mapView,event.deltaY<0?.8:1.25,anchor);
      this.renderMap();
    },
  };
}

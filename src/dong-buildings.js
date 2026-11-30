import { mapProjection, viewRatio, viewPixelWidth } from './map.js';
import { createDongBoundary } from './dong-boundary.js';
import { buildingDisplayInfo, footprintAnchor } from './building-ui.js';
import { loadBuildingManifest, loadBuildingTile, visibleBuildingTiles } from './building-data.js';
import { loadVWorldBuildings, mergeBuildingSources, planVWorldBuildingTiles } from './vworld-buildings.js';

const MAX_DRAWN = 450, MAX_OSM_TILES = 36;
const escaped = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const status = (state,message='',extras={}) => ({state,message,count:0,osmCount:0,vworldCount:0,limited:false,canRetry:false,...extras});
const includesPoint = ([w,s,e,n],[x,y]) => x>=w && x<=e && y>=s && y<=n;

function viewBounds(view) {
  const [west,north]=mapProjection.toLL(view.x,view.y);
  const [east,south]=mapProjection.toLL(view.x+view.w,view.y+view.w*viewRatio(view));
  return [west,south,east,north];
}
const midpoint = ([w,s,e,n]) => [(w+e)/2,(s+n)/2];
const clipBounds = ([w,s,e,n],[w2,s2,e2,n2]) => [Math.max(w,w2),Math.max(s,s2),Math.min(e,e2),Math.min(n,n2)];
const validBounds = ([w,s,e,n]) => e>w && n>s;
const tooWide = ([w,s,e,n]) => e-w>.09 || n-s>.075;

function sourceBounds(bounds, boundary) {
  // A preview can load a few WFS tiles without querying a whole town.
  const planned=planVWorldBuildingTiles(bounds);
  if (planned.length>0 && planned.length<=9) return {bounds,limited:false};
  const center=midpoint(bounds);
  const [x,y]=!boundary.contains(center) && includesPoint(bounds,boundary.center) ? boundary.center : center;
  const small=clipBounds(bounds,[x-.003,y-.003,x+.003,y+.003]);
  return {bounds:small,limited:true};
}

const anchorCache=new WeakMap();
function anchorFor(feature) {
  if (!anchorCache.has(feature)) anchorCache.set(feature,footprintAnchor(feature.geometry)?.point);
  return anchorCache.get(feature);
}
function visibleFeatures(features, bounds, boundary) {
  const seen=new Set();
  return features.filter(feature=>{
    if (!feature?.geometry || feature.properties?.id==null || seen.has(feature.properties.id)) return false;
    const center=anchorFor(feature);
    if (!center || !includesPoint(bounds,center) || !boundary.contains(center)) return false;
    seen.add(feature.properties.id);
    return true;
  });
}
function footprintPath(geometry) {
  const parts=geometry.type==='Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const paths=[];
  for (const part of parts) for (const ring of part) {
    if (ring.length<4 || !ring.every(p=>Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return '';
    paths.push(ring.map(([lon,lat],i)=>{
      const [x,y]=mapProjection.toXY(lon,lat);
      return (i?'L':'M')+x.toFixed(4)+','+y.toFixed(4);
    }).join('')+'Z');
  }
  return paths.join('');
}
function prepareRows(features, center) {
  // Order by distance so the cap and the "건물로 확대" action cover what's in front of the user.
  return features.map(feature=>{
    const point=anchorFor(feature);
    const dx=(point[0]-center[0])*Math.cos(center[1]*Math.PI/180), dy=point[1]-center[1];
    const source=feature.properties.source==='vworld' ? 'vworld' : 'osm';
    return {id:source+':'+feature.properties.id,feature,point,source,distance:dx*dx+dy*dy};
  }).sort((a,b)=>a.distance-b.distance || a.id.localeCompare(b.id)).slice(0,MAX_DRAWN).map(row=>({
    ...row, info:buildingDisplayInfo(row.feature.properties), path:footprintPath(row.feature.geometry),
  })).filter(row=>row.path);
}
function footprintMarkup(rows, selectedId) {
  return rows.map(row=>{
    const selected=row.id===selectedId ? ' is-selected' : '';
    return `<path class="dong-building-shape${selected}" data-dong-building="${escaped(row.id)}" fill-rule="evenodd" d="${row.path}"><title>${escaped(row.info.title)}</title></path>`;
  }).join('');
}

const defaults = {manifest:loadBuildingManifest, tile:loadBuildingTile, wfs:loadVWorldBuildings};
export function createDongBuildingLayer({sources=defaults, delay=140}={}) {
  let signature='', timer=null, request=null, rows=[];
  function key(app) {
    const view=app.mapView;
    if (!app.dongBuildingsEnabled || !app.selectedDong || app.tab!=='map' || app.mapDisplay!=='2d' || app.mapDataMode!=='real' || !view) return '';
    return [app.selectedDong,app.boundaryMode,view.x,view.y,view.w,viewRatio(view),app.vworldAvailable].join('|');
  }
  function stop() {clearTimeout(timer); request?.abort(); request=null;}
  function publish(app,features, center,{failed=false,limited=false,loading=false}={}) {
    rows=prepareRows(features,center);
    const pinned=rows.find(row=>row.id===app.dongBuildingInfo?.id);
    app.dongBuildingInfo=pinned ? {...pinned.info,id:pinned.id} : null;
    app.dongBuildingMarkup=footprintMarkup(rows,pinned?.id);
    const names=new Set();
    app.dongBuildingPreview=rows.filter(row=>{
      if (row.info.title==='이름 미등록 건물' || names.has(row.info.title) || names.size>=3) return false;
      names.add(row.info.title); return true;
    }).map(row=>({id:row.id,title:row.info.title}));
    const count=rows.length, osmCount=rows.filter(r=>r.source==='osm').length;
    const capped=features.length>MAX_DRAWN;
    const scope=count ? `현재 화면에 건물 외곽 ${count.toLocaleString()}개 표시` : '현재 화면에서 확인된 건물 외곽이 없습니다.';
    let state, message;
    if (loading) {state='loading'; message=count ? scope+' · 브이월드 조회 중' : '건물 외곽을 확인하고 있어요.';}
    else if (failed) {state=count ? 'partial' : 'error'; message=count ? scope+' · 일부 자료 조회 실패' : '건물 자료를 모두 확인하지 못했습니다.';}
    else if (limited || capped) {state='partial'; message=scope+(capped ? ' · 가까운 건물부터 표시' : ' · 일부 범위 조회');}
    else {state=count ? 'ready' : 'empty'; message=count ? scope+' · 누르면 건물 정보' : scope;}
    app.dongBuildingStatus=status(state,message,{count,osmCount,vworldCount:count-osmCount,limited:limited || capped,canRetry:failed});
    app.renderMap();
  }

  return {
    dongBuildingsEnabled:true, dongBuildingMarkup:'', dongBuildingInfo:null, dongBuildingPreview:[], dongBuildingStatus:status('off'),
    scheduleDongBuildings(force=false) {
      const next=key(this);
      if (next===signature && force!==true) return;
      signature=next; stop();
      const hadFeatures=Boolean(this.dongBuildingMarkup);
      rows=[]; this.dongBuildingInfo=null; this.dongBuildingMarkup=''; this.dongBuildingPreview=[];
      if (hadFeatures) this.renderMap();
      if (!next) {this.dongBuildingStatus=status('off');return;}
      const boundary=createDongBoundary(this.mapSelectedRegion,this.data.geo);
      if (!boundary) {this.dongBuildingStatus=status('missing','동 경계가 없어 건물의 소속을 확인할 수 없습니다.');return;}
      const screen=viewBounds(this.mapView), bounds=clipBounds(screen,boundary.bounds);
      if (!validBounds(bounds)) {this.dongBuildingStatus=status('outside','선택한 동이 화면 밖에 있습니다.');return;}
      if (tooWide(bounds) || tooWide(screen) && this.mapView.w/viewPixelWidth(this.mapView)>.22) {
        this.dongBuildingStatus=status('zoom','선택한 동을 더 확대하면 건물 외곽이 보입니다.');return;
      }
      const app=this, useWfs=this.vworldAvailable===true, center=midpoint(screen);
      const active=new AbortController(); request=active;
      const current=()=>!active.signal.aborted && signature===next && key(app)===next;
      this.dongBuildingStatus=status('loading','건물 외곽을 확인하고 있어요.');
      timer=setTimeout(async()=>{
        let failed=false, limited=false, osm=[];
        try {
          const manifest=await sources.manifest();
          if (!current()) return;
          const tiles=visibleBuildingTiles(manifest,bounds);
          if (tiles.length>MAX_OSM_TILES) {
            if (!useWfs) {app.dongBuildingStatus=status('zoom','건물 자료가 많습니다. 동을 더 확대해 주세요.');return;}
            limited=true;
          } else {
            const loaded=await Promise.allSettled(tiles.map(sources.tile));
            if (!current()) return;
            failed=loaded.some(job=>job.status==='rejected');
            osm=visibleFeatures(loaded.flatMap(job=>job.status==='fulfilled' ? job.value : []),bounds,boundary);
          }
        } catch {failed=true;}
        if (!current()) return;
        if (!useWfs) {publish(app,osm,center,{failed,limited});return;}
        if (osm.length) publish(app,osm,center,{loading:true});
        try {
          const scope=sourceBounds(bounds,boundary);
          const data=await sources.wfs(scope.bounds,{signal:active.signal});
          if (!current()) return;
          const official=visibleFeatures(data.features,scope.bounds,boundary);
          limited ||= scope.limited || Boolean(data.metadata.truncated);
          failed ||= Boolean(data.metadata.failedTiles || data.metadata.outOfRange);
          publish(app,mergeBuildingSources(osm,official).features,center,{failed,limited});
        } catch {if (current()) publish(app,osm,center,{failed:true,limited});}
      },delay);
    },
    retryDongBuildings() {this.scheduleDongBuildings(true);},
    pickDongBuilding(id) {
      if (!signature || key(this)!==signature) return;
      const row=rows.find(item=>item.id===id);
      if (!row) return;
      this.dongBuildingInfo={...row.info,id:row.id};
      this.dongBuildingMarkup=footprintMarkup(rows,id); this.renderMap();
    },
    closeDongBuilding() {
      if (!this.dongBuildingInfo) return;
      this.dongBuildingInfo=null; this.dongBuildingMarkup=footprintMarkup(rows,null); this.renderMap();
    },
    dongBuildingCoordinate(preferHeight=false) {
      if (!signature || signature!==key(this)) return null;
      const pinned=rows.find(row=>row.id===this.dongBuildingInfo?.id);
      const raised=preferHeight && rows.find(({feature:{properties:p}})=>p.heightSource!=='unknown' && Number.isFinite(p.height) && p.height>0);
      return (pinned || raised || rows[0])?.point || null;
    },
    zoomToDongBuildings() {
      const boundary=createDongBoundary(this.mapSelectedRegion,this.data.geo);
      if (!boundary || !this.mapView) return;
      const [x,y]=mapProjection.toXY(...(this.dongBuildingCoordinate() || boundary.center));
      const view=this.mapView, width=viewPixelWidth(view), ratio=viewRatio(view);
      const w=Math.max(1.5*width/440, Math.min(6*width/440,view.w*.65));
      this.dongBuildingsEnabled=true;
      this.mapView={...view,x:x-w/2,y:y-w*ratio/2,w}; this.renderMap();
    },
    destroyDongBuildings() {stop();signature='';rows=[];},
  };
}

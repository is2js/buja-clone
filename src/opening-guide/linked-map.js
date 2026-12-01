import {createMapNavigation, mapProjection, resizeMapView, visibleMapTiles, zoomMapView} from '../map.js';
import {clinicSvg} from '../clinic-map.js';
import {metroSvg, metroStationName} from '../clinic-metro-map.js';
import {FACILITY_LABELS, validCoordinate} from '../clinic-notebook.js';
import {clinicMarkerLabel} from '../clinic-marker-label.js';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from './linked-map-view.js';
import {OpeningMapScene} from './linked-map-3d.js';
import '../clinic-map.css';
import './linked-map.css';

const svgNS = 'http://www.w3.org/2000/svg';
let previewId = 0;
function svgElement(tag, attributes) {
  const el = document.createElementNS(svgNS, tag);
  for (const [k,v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
}
let metroRequest;
function loadMetro() {
  if (!metroRequest) {
    metroRequest = fetch(new URL('../data/clinic-metro.json',document.baseURI))
      .then(response => {if (!response.ok) throw Error(String(response.status)); return response.json();})
      .catch(error => {metroRequest = null; throw error;});
  }
  return metroRequest;
}

class OpeningLinkedMap extends HTMLElement {
  constructor() {
    super();
    this.mode3d = new OpeningMapScene(this);
    this.nav = createMapNavigation();
    this.nav.renderMap = () => this.moving();
    this.rows = [];
    this.selectedIndex = -1;
    this.active = false;
    this.tileFailures = new Set();
  }

  connectedCallback() {
    this.innerHTML = `
      <div class="olmap-bar"><p data-caption></p><div class="olmap-tools">
        <div class="olmap-modes" role="group" aria-label="지도 보기"><button type="button" data-mode="2d" aria-pressed="true">2D</button><button type="button" data-mode="3d" aria-pressed="false">3D</button></div>
        <button type="button" data-near hidden>건물 가까이</button>
        <button type="button" data-zoom=".68" aria-label="지도 확대">＋</button>
        <button type="button" data-zoom="1.47" aria-label="지도 축소">−</button>
        <button type="button" data-fit>반경 맞춤</button>
      </div></div>
      <div class="olmap-frame">
        <svg class="olmap-surface" role="group" aria-label="후보지 주변 의료기관과 철도 지도" tabindex="0">
          <g data-tiles aria-hidden="true"></g><g data-ring aria-hidden="true"></g>
          <g data-transit></g><g data-anchor aria-hidden="true"></g>
          <g data-facilities></g><g data-highlight aria-hidden="true"></g>
        </svg>
        <div class="olmap-scene" data-scene hidden></div>
        <div class="olmap-marker-preview" role="tooltip" hidden></div>
        <a class="olmap-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a>
      </div>
      <p class="olmap-notice" data-notice role="status"></p>
      <div class="olmap-detail" aria-live="polite"><strong data-detail></strong><div data-choices></div></div>
      <p class="olmap-source" data-3d-credit hidden>건물 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap 기여자</a> · 층수 기반 높이는 추정치입니다. 지형 <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles / Mapzen · USGS</a></p>
      <p class="olmap-source">◆ 기준점 · 점선은 직선 반경 · 철도선은 역 사이 개략도 <a href="#sources">자료 출처</a></p>`;
    this.surface = this.querySelector('svg');
    this.tileLayer = this.querySelector('[data-tiles]');
    this.frame = this.querySelector('.olmap-frame');
    this.preview = this.querySelector('.olmap-marker-preview');
    this.preview.id = 'opening-marker-preview-' + (++previewId);
    this.abort = new AbortController();
    const listen = (target,event,fn,options={}) => target.addEventListener(event,fn,{...options,signal:this.abort.signal});
    listen(this.frame,'pointerover',e=>{
      if (e.pointerType==='mouse' || e.pointerType==='pen') this.showMarkerPreview(e.target.closest('[data-clinic-preview]'));
    });
    listen(this.frame,'focusin',e=>{
      const marker=e.target.closest('[data-clinic-preview]');
      if (marker?.matches(':focus-visible')) this.showMarkerPreview(marker);
    });
    for (const event of ['pointerout','focusout']) listen(this.frame,event,e=>{
      if (this.previewMarker?.contains(e.target) && !this.previewMarker.contains(e.relatedTarget)) this.hideMarkerPreview();
    });
    for (const event of ['pointerdown','wheel']) listen(this.frame,event,()=>this.hideMarkerPreview(),{capture:true,passive:true});
    listen(document,'keydown',e=>{if (e.key==='Escape') this.hideMarkerPreview();});
    for (const [event,method] of [
      ['pointerdown','onMapPointerDown'],['pointermove','onMapPointerMove'],
      ['pointerup','onMapPointerUp'],['pointercancel','onMapPointerCancel'],
    ]) listen(this.surface,event,e => this.nav[method](e));
    listen(this.surface,'wheel',e => {
      // Leave normal page scrolling available while browsing a long guide.
      if (e.ctrlKey || e.metaKey) this.nav.onMapWheel(e);
    },{passive:false});
    listen(this,'click',e => this.activate(e.target, e.detail !== 0));
    listen(this.surface,'keydown',e => {
      const hit = e.target.closest('[data-clinic-group],[data-clinic-metro]');
      if (hit && (e.key==='Enter' || e.key===' ')) {e.preventDefault(); this.activate(hit,false);return;}
      if (e.target!==this.surface || !this.nav.mapView) return;
      const directions = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
      if (directions[e.key]) {
        const [dx,dy]=directions[e.key],v=this.nav.mapView;
        e.preventDefault(); this.nav.mapView={...v,x:v.x+v.w*.2*dx,y:v.y+v.w*v.ratio*.2*dy}; this.draw();
      }
    });
    listen(this.tileLayer,'error',e => {
      if (e.target.localName!=='image' || !this.tileLayer.contains(e.target)) return;
      this.tileFailures.add(e.target.getAttribute('href'));this.updateNotice();
    },{capture:true});
    this.resizeObserver = new ResizeObserver(() => {
      this.hideMarkerPreview();
      if (this.mode3d.scene) {this.mode3d.scene.resize();return;}
      if (!this.active || !this.nav.mapView) return;
      const dims=this.dimensions(),current=this.nav.mapView;
      if(!dims.width || !dims.height || (dims.width===current.pixelWidth && Math.abs(dims.height/dims.width-current.ratio)<.001))return;
      this.nav.mapView=resizeMapView(current,dims);this.draw();
    });
    this.resizeObserver.observe(this.surface);
    if ('IntersectionObserver' in window) {
      this.visibility = new IntersectionObserver(entries => {
        this.active=entries.some(entry=>entry.isIntersecting);
        if (this.active) this.showMap();
      });
      this.visibility.observe(this);
    } else {
      this.active=true;this.showMap();
    }
  }

  disconnectedCallback() {
    this.hideMarkerPreview();
    this.mode3d.close('',false);
    this.abort?.abort();
    this.visibility?.disconnect();
    this.resizeObserver?.disconnect();
    clearTimeout(this.drawTimer);
    this.nav.onMapPointerCancel();
    this.nav.mapView=null;
    this.active=false;
    this.tileSignature='';
  }

  setSelection(site, rows, radius, pointIndex) {
    this.hideMarkerPreview();
    const changed = this.site?.id!==site?.id || this.radius!==radius;
    const previous = this.rows[this.selectedIndex];
    this.rows = Array.from(rows || []);
    this.site=site;
    this.radius=radius;
    this.selectedIndex=Number.isInteger(pointIndex) ? pointIndex : -1;
    if (changed) {
      this.circle=openingMapRadius(site?.coordinate, radius);
      this.nav.mapView=null;
      this.nav.onMapPointerCancel();
    } else if (this.rows[this.selectedIndex]!==previous) {
      this.nav.mapView=revealOpeningPlace(this.nav.mapView,this.rows[this.selectedIndex]?.coordinate);
    }
    this.groupIndexes=[];
    this.stationLabel='';
    if (this.surface && (this.active || this.mode3d.active)) this.showMap();
  }

  updateMode() {
    this.hideMarkerPreview();
    const active = this.mode3d.active;
    this.classList.toggle('olmap-is-3d',active);
    this.surface.inert = active;
    this.querySelector('[data-scene]').hidden = !active;
    this.querySelector('[data-3d-credit]').hidden = !active;
    this.querySelector('[data-near]').hidden = !active;
    this.querySelector('[data-near]').disabled = !this.mode3d.scene;
    this.querySelector('.olmap-credit').hidden = active;
    for (const button of this.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed',String(active === (button.dataset.mode==='3d')));
    this.updateNotice();
  }

  dimensions() {
    const box=this.surface.getBoundingClientRect();
    return {width:box.width,height:box.height};
  }

  showMarkerPreview(marker) {
    if (!marker || marker===this.previewMarker) return;
    this.hideMarkerPreview();
    this.previewMarker=marker;
    // Both renderers supply accessible marker names. Suppress the delayed
    // native title when the immediate preview is available.
    marker.removeAttribute('title');
    marker.querySelector(':scope > title')?.remove();
    marker.setAttribute('aria-describedby',this.preview.id);
    this.preview.textContent=marker.dataset.clinicPreview;
    this.preview.hidden=false;
    const box=marker.getBoundingClientRect(), frame=this.frame.getBoundingClientRect();
    const x=box.left+box.width/2-frame.left-this.frame.clientLeft;
    const y=box.top-frame.top-this.frame.clientTop;
    const gutter=6, width=this.preview.offsetWidth, height=this.preview.offsetHeight;
    const left=Math.max(gutter,Math.min(x-width/2,this.frame.clientWidth-width-gutter));
    const top=y-height-gutter>=gutter ? y-height-gutter : y+box.height+gutter;
    this.preview.style.left=left+'px';
    this.preview.style.top=Math.max(gutter,Math.min(top,this.frame.clientHeight-height-gutter))+'px';
  }

  hideMarkerPreview() {
    if (!this.previewMarker) return;
    this.previewMarker.removeAttribute('aria-describedby');
    this.previewMarker=null;
    this.preview.hidden=true;
  }

  showMap() {
    const dims=this.dimensions(), view=this.nav.mapView;
    if (!view) this.nav.mapView=fitOpeningMap(this.circle,dims);
    else if (dims.width>0 && dims.height>0 && (view.pixelWidth!==dims.width || Math.abs(view.ratio-dims.height/dims.width)>.001)) this.nav.mapView=resizeMapView(view,dims);
    if (this.mode3d.active) {
      this.mode3d.syncCamera();
      this.mode3d.syncOverlay();
      this.updateCaption();this.updateDetails();
    } else this.draw();
    if (!this.transit && !this.loadingTransit && !this.transitFailed) {
      this.loadingTransit=true;
      loadMetro().then(data=>{this.transit=data;}).catch(()=>{this.transitFailed=true;})
        .finally(()=>{this.loadingTransit=false;if(this.isConnected && this.active){if(this.mode3d.active)this.mode3d.syncOverlay();else this.draw();this.updateNotice();}});
    }
  }

  moving() {
    const v=this.nav.mapView;
    if (!v || !this.active) return;
    this.surface.setAttribute('viewBox',[v.x,v.y,v.w,v.w*v.ratio].join(' '));
    clearTimeout(this.drawTimer);
    this.drawTimer=setTimeout(()=>this.draw(),100);
  }

  updateTiles(view) {
    const tiles=visibleMapTiles(view);
    const signature=tiles.map(tile=>tile.href).join('|');
    if(signature===this.tileSignature) return;
    this.tileSignature=signature;
    const existing=new Map([...this.tileLayer.children].map(tile=>[tile.getAttribute('href'),tile]));
    for (const tile of tiles) {
      if (existing.has(tile.href)) {existing.delete(tile.href);continue;}
      const {href,x,y,width,height}=tile;
      this.tileLayer.append(svgElement('image',{href,x,y,width,height,preserveAspectRatio:'none'}));
    }
    for(const [key,tile] of existing) {tile.remove();this.tileFailures.delete(key);}
  }

  updateCaption() {
    this.querySelector('[data-caption]').textContent=`${this.site.name} · 반경 ${this.radius===1000?'1km':this.radius+'m'} · 기관 ${this.rows.length}곳`;
  }

  draw() {
    if (!this.active || !this.isConnected || this.mode3d.active) return;
    this.hideMarkerPreview();
    const v=this.nav.mapView;
    if (!v) {
      this.querySelector('[data-caption]').textContent=this.site?.name || '';
      for (const layer of this.surface.children) layer.replaceChildren();
      this.tileSignature='';
      this.tileFailures.clear();
      this.updateNotice();this.updateDetails();
      return;
    }
    this.updateCaption();
    this.surface.setAttribute('viewBox',[v.x,v.y,v.w,v.w*v.ratio].join(' '));
    this.updateTiles(v);
    const ring = svgElement('polygon',{class:'clinic-radius',points:this.circle.points.map(p=>p.join(',')).join(' ')});
    this.querySelector('[data-ring]').replaceChildren(ring);
    const transit=metroSvg(this.transit,v,mapProjection);
    this.querySelector('[data-transit]').innerHTML=transit.routes+transit.stops;
    const facilities=clinicSvg({active:true,points:this.rows},v,mapProjection);
    this.groups=facilities.groups;
    this.querySelector('[data-facilities]').innerHTML=facilities.markup;
    const unit=v.w/v.pixelWidth;
    const transform = point=>'translate('+mapProjection.toXY(...point).join(' ')+') scale('+unit+')';
    this.querySelector('[data-anchor]').replaceChildren(svgElement('path',{
      class:'olmap-anchor',d:'M0 -8 8 0 0 8 -8 0Z',transform:transform(this.site.coordinate),
    }));
    const point=this.rows[this.selectedIndex];
    const highlight=this.querySelector('[data-highlight]');
    highlight.replaceChildren();
    if(validCoordinate(point?.coordinate)) {
      highlight.append(svgElement('circle',{class:'olmap-selected',cx:0,cy:0,r:16,transform:transform(point.coordinate)}));
    }
    this.updateNotice();this.updateDetails();
  }

  updateNotice() {
    let notice='';
    if (this.mode3d.active) notice = Object.values(this.mode3d.status).filter(Boolean).join(' ');
    else if(!this.nav.mapView)notice='이 후보지의 지도 좌표를 확인할 수 없습니다.';
    else {
      const messages=[this.mode3d.message].filter(Boolean);
      if(!this.tileSignature)messages.push('지도를 확대하면 도로 배경을 표시합니다.');
      if(this.tileFailures.size)messages.push('일부 배경지도를 불러오지 못했습니다. 기준점과 기관은 등록 좌표에 표시합니다.');
      if(this.transitFailed)messages.push('철도 레이어를 불러오지 못했습니다.');
      if(!this.rows.length)messages.push('선택한 조건에 해당하는 기관 좌표가 없습니다.');
      notice=messages.join(' ');
    }
    this.querySelector('[data-notice]').textContent=notice;
  }

  updateDetails() {
    const selected=this.rows[this.selectedIndex];
    const slot=this.querySelector('[data-choices]');
    slot.replaceChildren();
    let info=this.stationLabel || '';
    if (this.groupIndexes?.length) {
      info=`가까이 표시된 기관 ${this.groupIndexes.length}곳`;
      for (const index of this.groupIndexes) {
        const row=this.rows[index],button=document.createElement('button');
        button.type='button';button.dataset.place=String(index);button.textContent=clinicMarkerLabel(row.name,row.openedOn);slot.append(button);
      }
    } else if (!info && selected) {
      const label=selected.typeLabel || FACILITY_LABELS[selected.kind];
      info=[selected.name,label,selected.openedOn?'개설 '+selected.openedOn:'개설일 미제공'].filter(Boolean).join(' · ');
    }
    this.querySelector('[data-detail]').textContent=info;
  }

  showStation(station) {
    const name=metroStationName(station);
    const lines=new Set(station.lines.map(line=>line.name));
    if(this.site?.name===name)for(const line of this.site.lines || [])lines.add(line);
    this.groupIndexes=[];this.stationLabel=[name,...lines].join(' · ');this.updateDetails();
  }

  inspectSceneRows(rows) {
    const indexes=rows.map(row=>this.rows.indexOf(row)).filter(i=>i>=0);
    if (indexes.length===1) this.dispatchEvent(new CustomEvent('guide-place',{bubbles:true,detail:{index:indexes[0]}}));
    else if (indexes.length) { this.stationLabel='';this.groupIndexes=indexes;this.updateDetails(); }
  }

  activate(target, mouseClick) {
    const hit=target.closest('button,[data-clinic-group],[data-clinic-metro]');
    if (!hit || !this.contains(hit) || !this.nav.mapView) return;
    this.hideMarkerPreview();
    if (hit.dataset.mode==='3d') {this.mode3d.open();return;}
    if (hit.dataset.mode==='2d') {if(this.mode3d.active)this.mode3d.close();return;}
    if (hit.hasAttribute('data-near')) {this.mode3d.focusBuildings();return;}
    if (hit.hasAttribute('data-zoom')) {
      if (this.mode3d.active) {this.mode3d.scene?.zoomBy(Number(hit.dataset.zoom)<1?1:-1);return;}
      this.nav.mapView=zoomMapView(this.nav.mapView,Number(hit.dataset.zoom));this.draw();return;
    }
    if (hit.hasAttribute('data-fit')) {
      this.nav.mapView=fitOpeningMap(this.circle,this.dimensions());this.showMap();return;
    }
    if(mouseClick && this.surface.contains(hit) && this.nav.mapDidDrag)return;
    if (hit.hasAttribute('data-clinic-metro')) {
      const station=this.transit?.stations.find(s=>s.id===hit.dataset.clinicMetro);
      if(station)this.showStation(station);
      return;
    }
    let index=Number(hit.dataset.place);
    if(hit.hasAttribute('data-clinic-group')) {
      const group=this.groups[Number(hit.dataset.clinicGroup)];
      if(!group)return;
      const indexes=group.rows.map(row=>this.rows.indexOf(row)).filter(i=>i>=0);
      if(indexes.length>1) {this.stationLabel='';this.groupIndexes=indexes;this.updateDetails();return;}
      index=indexes[0];
    }
    if(Number.isInteger(index) && this.rows[index]) {
      this.dispatchEvent(new CustomEvent('guide-place',{bubbles:true,detail:{index}}));
    }
  }
}

customElements.define('opening-linked-map',OpeningLinkedMap);

import {createMapNavigation, mapProjection, resizeMapView, visibleMapTiles, zoomMapView} from '../map.js';
import {clinicSvg, clinicEventPoint} from '../clinic-map.js';
import {metroSvg, metroStationName} from '../clinic-metro-map.js';
import {FACILITY_LABELS, validCoordinate} from '../clinic-notebook.js';
import {clinicDateLabel, clinicPreviewLines, clinicSupplementLabel, createOpeningBadge, isRecentClinicOpening, renderClinicContact, renderClinicPreview} from '../clinic-marker-label.js';
import {catchmentGroupLabel,catchmentGroups,catchmentSvg} from '../clinic-catchment-overlay.js';
import {FacilityCatchment,facilityCatchmentSummary} from '../clinic-catchment.js';
import {renderApartmentRows} from './apartment-list.js';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from './linked-map-view.js';
import {radiusLabel} from './radii.js';
import {trafficVolume,trafficCoverage} from './station-ridership.js';
import {OpeningMapScene} from './linked-map-3d.js';
import {drawSurveySvg, SurveyMapState} from './linked-map-survey.js';
import {CommercialOutlines} from './commercial-buildings.js';
import {BrokerMapLayer} from './broker-map.js';
import {BuildingUseMap} from './building-use-map.js';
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
    this.survey = new SurveyMapState(this);
    this.brokers = new BrokerMapLayer(this);
    this.uses = new BuildingUseMap(this);
    this.catchment = new FacilityCatchment(()=>this.refreshCatchment());
    this.nav = createMapNavigation(zoomMapView, {rightDrag:true});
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
      <div class="olmap-survey-tools"><button type="button" data-shop-switch aria-pressed="true"><span aria-hidden="true">▤</span> 상가 분포</button>
        <button type="button" data-broker-switch aria-pressed="true"><span class="broker-key" aria-hidden="true">부</span> 중개사무소</button>
        <button type="button" data-use-switch aria-pressed="true"><i class="use-first-key" aria-hidden="true">1</i> 건축물 용도</button>
        <button type="button" data-room-pick aria-pressed="false">후보 호실 찍기</button><button type="button" data-room-at-center hidden>지도 중심에 찍기</button>
        <span data-shop-status role="status"></span><button type="button" data-shop-retry hidden>다시 불러오기</button></div>
      <div class="olmap-broker-status" role="status"><span data-broker-status></span><button type="button" data-broker-retry hidden>연락처 다시 불러오기</button></div>
      <div class="olmap-use-status" role="status"><span data-use-status></span><button type="button" data-use-retry hidden>건물 용도 다시 불러오기</button></div>
      <div class="olmap-survey-guide" data-room-instruction role="status"></div>
      <div class="olmap-survey-tools" data-field-note hidden><span data-field-label></span><button type="button" data-clear-walk>경로선 닫기</button></div>
      <div class="olmap-frame">
        <svg class="olmap-surface" role="group" aria-label="후보지 주변 의료기관·상가·중개사무소·후보 호실 지도" tabindex="0">
          <g data-tiles aria-hidden="true"></g><g data-ring aria-hidden="true"></g>
          <g data-commercial-outlines></g><g data-shops></g><g data-use-pins></g><g data-catchment-layer></g><g data-transit></g><g data-anchor aria-hidden="true"></g>
          <g data-field-line aria-hidden="true" pointer-events="none"></g><g data-broker-pins></g><g data-facilities></g><g data-highlight aria-hidden="true"></g><g data-rooms></g><g data-use-ranked></g><g data-broker-priority></g><g data-use-priority></g>
          <g data-rental-pins></g>
        </svg>
        <div class="olmap-scene" data-scene hidden></div>
        <div class="olmap-marker-preview" role="tooltip" hidden></div>
        <section class="olmap-broker-contact" data-broker-contact aria-label="지도에서 선택한 중개사무소" hidden>
          <header><strong aria-live="polite" tabindex="-1"></strong><button type="button" data-broker-close aria-label="중개사무소 연락처 닫기">닫기</button></header>
          <div data-broker-body></div>
        </section>
        <a class="olmap-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a>
      </div>
      <p class="olmap-gesture-hint"><span class="olmap-mouse-hint">휠 확대·축소 · 드래그 이동<span class="olmap-rotate-hint"> · 오른쪽 드래그 회전·기울기</span></span><span class="olmap-touch-hint">한 손가락 이동 · 두 손가락 확대·축소<span class="olmap-rotate-hint"> · 두 손가락으로 돌려 회전, 위아래로 밀어 기울기</span></span></p>
      <p class="olmap-notice" data-notice role="status"></p>
      <section class="olmap-recommended" data-recommended-buildings aria-label="통증 한의원 임장 추천">
        <header><h4>통증 한의원 임장 추천</h4><span>건물별 답사 순위</span></header>
        <p data-recommended-message role="status"></p><p data-recommended-excluded hidden></p><button type="button" data-recommended-retry hidden>추천 다시 불러오기</button>
        <div class="olmap-rec-choices" data-recommended-choices></div>
      </section>
      <section class="olmap-building-use-detail" data-use-detail aria-label="선택한 주소의 건축물 용도" aria-live="polite" hidden>
        <header><strong></strong><button type="button" data-use-close>닫기</button></header>
        <p data-use-address></p><div data-use-assessment></div><p data-use-record></p>
        <p>계약 전에는 해당 층·호의 용도를 확인하세요. <a href="https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=15000000098" target="_blank" rel="noopener">건축물대장 열람 ↗</a></p>
        <button type="button" data-open-offices>주변 중개사 연락처 보기</button></section>
      <div class="olmap-detail" aria-live="polite"><strong data-detail></strong><div data-choices></div></div>
      <div class="provider-facts">
        <facility-footfall guide-from="field-map" hidden></facility-footfall>
        <field-walk data-provider hidden></field-walk>
      </div>
      <section data-catchment-panel class="olmap-catchment" aria-label="선택한 병·의원의 배후 아파트" hidden>
        <div><span class="olmap-house-icon" aria-hidden="true">⌂</span><strong role="status" data-catchment-summary></strong>
          <button type="button" data-catchment-clear>기관 선택 해제</button></div>
        <p data-catchment-note></p>
        <button type="button" data-catchment-retry hidden>다시 불러오기</button>
        <details data-catchment-list hidden><summary>반경 내 단지 보기</summary><ul class="guide-apartment-rows" tabindex="0" aria-label="선택한 기관 주변 아파트, 가까운 순"></ul></details>
      </section>
      <p class="olmap-survey-key"><span data-shop-legend><i class="shop-sign">▤</i> 100m 격자 업소 묶음 · <i class="outline-sign"></i> 확대 시 OSM 상업·판매 건물</span>
        <span><i class="use-recommended-key">1</i> 한의원 추천 순위</span><span><i class="use-first-key">1</i> 건물 주용도 제1종</span><span><i class="use-mixed-key">복</i> 기타용도에 제1종 포함</span>
        <span><i class="room-unverified">?</i> 호실 용도 미확인</span><span><i class="room-ledger">✓</i> 대장 열람 기록</span><span data-room-first-key hidden><i class="room-verifiedFirst">1</i> 내가 대장으로 확인한 제1종 호실</span><span><i class="room-review">!</i> 변경·추가 확인</span></p>
      <p class="olmap-source" data-survey-source>청록·보라 표식은 국토교통부 건축물대장 표제부와 소상공인시장진흥공단 좌표가 연결된 주소입니다. 주황 외곽은 OSM 상업·판매 분류입니다. 표식이 없는 주소와 층·호별 용도는 건축물대장에서 확인하세요.</p>
      <p class="olmap-source" data-3d-credit hidden>건물 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap 기여자</a> · 층수 기반 높이는 추정치입니다. 지형 <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles / Mapzen · USGS</a></p>
      <p class="olmap-source">◆ 기준점 · 점선은 직선 반경 · 철도선은 역 사이 개략도 <a href="#sources">자료 출처</a></p>`;
    this.surface = this.querySelector('svg');
    this.tileLayer = this.querySelector('[data-tiles]');
    this.frame = this.querySelector('.olmap-frame');
    this.commercialOutlines = new CommercialOutlines(this.querySelector('[data-commercial-outlines]'),new URL('../data/buildings/',document.baseURI).href,
      message=>{this.commercialNotice=message;this.updateNotice();});
    this.preview = this.querySelector('.olmap-marker-preview');
    this.preview.id = 'opening-marker-preview-' + (++previewId);
    this.abort = new AbortController();
    const listen = (target,event,fn,options={}) => target.addEventListener(event,fn,{...options,signal:this.abort.signal});
    listen(this,'guide-building-use',e=>{if(e.detail?.id)this.brokers.dismiss();});
    listen(this,'guide-broker',e=>{if(e.detail?.id || this.brokers.choices.length)this.uses.clear();});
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
    const onMapSurface = target => target instanceof Element && this.frame.contains(target)
      && !!target.closest('.olmap-surface,.maplibregl-canvas-container');
    let rightDragStartedHere = false;
    listen(document,'pointerdown',e=>{
      rightDragStartedHere = e.button===2 && onMapSurface(e.target);
    },{capture:true,passive:true});
    listen(document,'contextmenu',e=>{
      // Windows can dispatch the menu at the release point outside the canvas.
      if (onMapSurface(e.target) || (rightDragStartedHere && e.button===2)) e.preventDefault();
      rightDragStartedHere = false;
    },{capture:true});
    listen(window,'blur',()=>{rightDragStartedHere=false;});
    listen(document,'keydown',e=>{if (e.key==='Escape') {this.hideMarkerPreview();this.brokers.dismiss(true);this.uses.clear();if(this.survey.picking)this.survey.togglePick();}});
    listen(this.frame,'click',e=>{
      if(this.uses.selected && !e.target.closest('[data-use-pin]') && !(this.surface.contains(e.target) && this.nav.mapDidDrag))this.uses.clear();
      if(e.target.closest('[data-broker-pin],[data-broker-contact]') || (this.surface.contains(e.target) && this.nav.mapDidDrag))return;
      this.brokers.dismiss();
    },{capture:true});
    for (const [event,method] of [
      ['pointerdown','onMapPointerDown'],['pointermove','onMapPointerMove'],
      ['pointerup','onMapPointerUp'],['pointercancel','onMapPointerCancel'],
    ]) listen(this.surface,event,e => this.nav[method](e));
    listen(this.surface,'lostpointercapture',e=>{
      if (e.target===this.surface) this.nav.onMapPointerCancel(e);
    });
    listen(this.surface,'wheel',e=>this.nav.onMapWheel(e),{passive:false});
    listen(this.surface,'click',e=>{
      if(this.survey.picking){
        e.stopPropagation();
        if (!this.nav.mapDidDrag) this.survey.pick(clinicEventPoint(e,this.nav.mapView,mapProjection));
      }
    });
    listen(this,'click',e => this.activate(e.target, e.detail !== 0));
    listen(this.surface,'keydown',e => {
      const hit = e.target.closest('[data-clinic-group],[data-clinic-metro],[data-shop-pin],[data-room-pin],[data-commercial-footprint],[data-catchment-pin],[data-broker-pin],[data-use-pin],[data-rental-pin]');
      if (this.survey.picking && hit && (e.key==='Enter' || e.key===' ')) {e.preventDefault();return;}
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
    this.survey.controls();
    this.brokers.updateControls();
    this.uses.panel();
    this.catchment.select(this.selectedOperatingPlace,this.radius);
    this.updateCatchmentPanel();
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
    this.commercialOutlines?.update(null);
    this.survey.reset();
    this.brokers.reset();
    this.uses.reset();
    this.catchment.select(null);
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
    this.catchment.select(this.selectedOperatingPlace,radius);
    this.updateCatchmentPanel();
    if (changed || this.rows[this.selectedIndex]!==previous) this.clearFieldWalk();
    if (changed) {
      this.survey.reset();
      this.brokers.reset();
      this.uses.reset();
      this.circle=openingMapRadius(site?.coordinate, radius);
      this.nav.mapView=null;
      this.nav.onMapPointerCancel();
    } else if (this.rows[this.selectedIndex]!==previous) {
      this.brokers.dismiss();
      this.uses.clear();
      this.survey.selected=null;
      this.nav.mapView=revealOpeningPlace(this.nav.mapView,this.rows[this.selectedIndex]?.coordinate);
    }
    this.groupIndexes=[];
    this.stationLabel='';
    this.survey.roomChoiceIds=[];
    if (this.surface && (this.active || this.mode3d.active)) this.showMap();
  }

  setRooms(rows) {
    this.survey.rooms=Array.from(rows || []);
    this.survey.refresh();
  }

  focusBroker(id) {
    return this.brokers.focus(id);
  }

  focusBuildingUse(id) {
    return this.uses.focus(id);
  }

  focusShopArea(id) {
    if (id==null) return;
    this.survey.focusId=String(id);
    this.survey.showShops=true;
    if (this.survey.state==='error') this.survey.state='idle';
    this.scrollIntoView({block:'center'});
    if(this.active && this.surface) this.showMap();
  }

  showFieldWalk(siteId,radius,coordinates,label) {
    if(this.site?.id!==siteId || this.radius!==radius || coordinates.length<2)return;
    this.fieldWalk=coordinates;
    this.querySelector('[data-field-label]').textContent='답사 경로 · '+label;
    this.querySelector('[data-field-note]').hidden=false;
    this.scrollIntoView({block:'center'});
    const points=coordinates.map(p=>mapProjection.toXY(...p));
    const x=points.map(p=>p[0]), y=points.map(p=>p[1]);
    const west=Math.min(...x), north=Math.min(...y);
    const view=fitOpeningMap({bounds:[west,north,Math.max(.001,Math.max(...x)-west),Math.max(.001,Math.max(...y)-north)]},this.dimensions());
    if(view)this.nav.mapView=view;
    if(this.mode3d.active){this.mode3d.syncCamera();this.mode3d.scene?.setRoute(coordinates);}
    else this.draw();
  }

  clearFieldWalk() {
    if(!this.fieldWalk)return;
    this.fieldWalk=null;
    this.querySelector('[data-field-note]').hidden=true;
    this.querySelector('[data-field-line]').replaceChildren();
    this.mode3d.scene?.setRoute([]);
  }

  applyShopFocus() {
    if (this.survey.focusId==null || !this.survey.data || !this.nav.mapView) return;
    const area=this.survey.data.areas.find(a=>String(a.id)===this.survey.focusId);
    this.survey.focusId=null;
    if (!area) return;
    const view=this.nav.mapView;
    const detailView=fitOpeningMap(openingMapRadius(area.coordinate,180),this.dimensions());
    if(!detailView)return;
    const w=Math.min(view.w,detailView.w), [x,y]=mapProjection.toXY(...area.coordinate);
    this.nav.mapView={...view,w,x:x-w/2,y:y-w*view.ratio/2};
    this.survey.selected=area;
    this.survey.roomChoiceIds=[];
    this.stationLabel='';this.groupIndexes=[];
    if(this.mode3d.active) {this.mode3d.syncCamera();this.mode3d.syncOverlay();}
    else this.draw();
    this.updateDetails();
  }

  updateMode() {
    this.hideMarkerPreview();
    const active = this.mode3d.active;
    if (active) this.commercialOutlines?.update(null);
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
    const lines=marker.clinicPreviewLines || this.groups?.[marker.dataset.clinicGroup]?.previewLines;
    if (lines) renderClinicPreview(this.preview,lines);
    else this.preview.textContent=marker.dataset.clinicPreview;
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
    if (!view) this.nav.mapView=fitOpeningMap(this.focusCircle(),dims);
    else if (dims.width>0 && dims.height>0 && (view.pixelWidth!==dims.width || Math.abs(view.ratio-dims.height/dims.width)>.001)) this.nav.mapView=resizeMapView(view,dims);
    this.survey.ensureShops();
    this.brokers.ensure();
    this.uses.ensure();
    this.survey.controls();
    if (this.mode3d.active) {
      this.mode3d.syncCamera();
      this.mode3d.syncOverlay();
      this.updateCaption();this.updateDetails();
    } else this.draw();
    this.applyShopFocus();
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

  get selectedOperatingPlace() {
    const row=this.rows[this.selectedIndex];
    return row?.closedOn ? null : row;
  }

  updateCaption() {
    const closed=this.rows.filter(row=>row.closedOn).length;
    this.querySelector('[data-caption]').textContent=`${this.site.name} · 반경 ${radiusLabel(this.radius)} · 기관 목록 ${this.rows.length-closed}곳 · 폐업 기록 ${closed}곳`;
  }

  focusCircle() {
    const state=this.catchment.state;
    return state ? openingMapRadius(state.center,state.radiusM) : this.circle;
  }

  updateCatchmentPanel() {
    const panel=this.querySelector('[data-catchment-panel]');
    if (!panel) return;
    const state=this.catchment.state, result=state?.result;
    this.querySelector('facility-footfall').facility=this.selectedOperatingPlace;
    this.querySelector('field-walk[data-provider]')?.setRoute?.(this.site,this.radius,null,this.selectedOperatingPlace);
    const details=panel.querySelector('details');
    const changed=this.panelKey!==this.catchment.key;
    if (changed) details.open=Boolean(state);
    this.panelKey=this.catchment.key;
    panel.hidden=!state;
    const summary=facilityCatchmentSummary(state);
    panel.querySelector('[data-catchment-summary]').textContent=summary;
    if(changed || this.lastSummary!==summary) {
      this.lastSummary=summary;
      this.dispatchEvent(new CustomEvent('guide-catchment',{bubbles:true,detail:state ?
        {name:state.name,center:[...state.center],radiusM:state.radiusM,summary} : null}));
    }
    panel.querySelector('[data-catchment-retry]').hidden=!state?.failed;
    const note=panel.querySelector('[data-catchment-note]');
    const pins=result?.complexes || [];
    note.textContent=result ? [
      '보라색 점선은 선택 기관의 반경, 집 표식은 단지 자료의 위치 기준점입니다.',
      pins.some(row=>row.sourceKey==='gg') ? '경기 보완 자료에는 같은 필지의 단지 내 놀이시설 위치가 사용됩니다.' : '',
      result.status==='partial' ? '일부 단지의 자료만 확인되어 합계가 작을 수 있습니다.' : '',
      result.source, result.asOf ? result.asOf+' 기준' : '',
    ].filter(Boolean).join(' ') : '';
    details.hidden=!pins.length;
    const list=details.querySelector('ul');
    if (this.panelResult!==result || changed) {
      renderApartmentRows(list,pins);
      this.panelResult=result;
    }
    const fit=this.querySelector('[data-fit]');
    fit.textContent=state ? '기관 반경 맞춤' : '반경 맞춤';
  }

  refreshCatchment() {
    if (!this.surface || !this.isConnected) return;
    this.updateCatchmentPanel();
    if (this.mode3d.active) this.mode3d.syncOverlay();
    else if (this.active && this.nav.mapView) this.drawCatchment();
  }

  drawCatchment() {
    this.querySelector('[data-catchment-layer]').innerHTML=catchmentSvg(this.catchment.state,this.nav.mapView,mapProjection);
  }

  inspectCatchment(group) {
    if (!group?.length) return;
    this.hideMarkerPreview();
    this.survey.selected=null;
    this.survey.roomChoiceIds=[];
    this.groupIndexes=[];
    this.stationLabel=catchmentGroupLabel(group);
    this.updateDetails();
  }

  draw() {
    if (!this.active || !this.isConnected || this.mode3d.active) return;
    this.hideMarkerPreview();
    const v=this.nav.mapView;
    if (!v) {
      this.commercialOutlines.update(null);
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
    const line=this.querySelector('[data-field-line]');
    line.replaceChildren();
    if(this.fieldWalk)line.append(svgElement('polyline',{class:'field-walk-line',points:this.fieldWalk.map(p=>mapProjection.toXY(...p).join(',')).join(' ')}));
    this.drawSurvey();
    this.brokers.draw(v);
    this.uses.draw(v);
    this.rentalPins?.draw(this.querySelector('[data-rental-pins]'),v);
    this.drawCatchment();
    const ring = svgElement('polygon',{class:'clinic-radius',points:this.circle.points.map(p=>p.join(',')).join(' ')});
    this.querySelector('[data-ring]').replaceChildren(ring);
    const transit=metroSvg(this.transit,v,mapProjection);
    this.querySelector('[data-transit]').innerHTML=transit.routes+transit.stops;
    const facilities=clinicSvg({active:true,points:this.rows,selectedPoint:this.rows[this.selectedIndex]},v,mapProjection);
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

  drawSurvey() {
    const v=this.nav.mapView;
    if (!v) return;
    drawSurveySvg({shops:this.querySelector('[data-shops]'),rooms:this.querySelector('[data-rooms]')},this.survey.mapState,v);
    this.commercialOutlines.update(this.survey.showShops ? v : null);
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
    this.querySelector('[data-notice]').textContent=[notice,!this.mode3d.active && this.commercialNotice].filter(Boolean).join(' ');
  }

  updateDetails() {
    const selected=this.rows[this.selectedIndex];
    const slot=this.querySelector('[data-choices]');
    slot.replaceChildren();
    let info=this.survey.selectedDescription() || this.stationLabel || '';
    const roomChoices=this.survey.roomChoiceIds.map(id=>this.survey.rooms.find(room=>room.id===id)).filter(Boolean);
    if (roomChoices.length) {
      info='같은 위치에 기록한 후보 호실 '+roomChoices.length+'개';
      for (const room of roomChoices) {
        const button=document.createElement('button');button.type='button';button.dataset.roomChoice=room.id;
        button.textContent=[room.label,room.unit].filter(Boolean).join(' · ');slot.append(button);
      }
    } else if (this.groupIndexes?.length) {
      info=`가까이 표시된 기관 ${this.groupIndexes.length}곳`;
      for (const index of this.groupIndexes) {
        const row=this.rows[index],button=document.createElement('button');
        button.type='button';button.dataset.place=String(index);renderClinicPreview(button,clinicPreviewLines([row]));slot.append(button);
      }
    }
    const detail=this.querySelector('[data-detail]');
    const showProvider=Boolean(!info && selected);
    detail.classList.toggle('provider-identity',showProvider);
    if (!showProvider) { detail.textContent=info; return; }
    const name=document.createElement('span');
    name.className='provider-identity-name';
    name.textContent=selected.name;
    if (isRecentClinicOpening(selected)) name.append(' ',createOpeningBadge(selected.supplemental?.dateKind==='permit'));
    const date=document.createElement('span');
    date.className='provider-identity-date';
    date.textContent=clinicDateLabel(selected,!selected.closedOn);
    date.title=clinicDateLabel(selected);
    date.setAttribute('aria-label',date.title);
    const kind=document.createElement('span');
    kind.className='provider-identity-kind';
    kind.textContent=selected.typeLabel || FACILITY_LABELS[selected.kind] || '';
    detail.replaceChildren(name,date,kind);
    const contact=document.createElement('span');
    contact.className='provider-contact';
    renderClinicContact(contact,selected);
    if (!contact.hidden) detail.append(contact);
    if (selected.closedOn && selected.address) {
      const address=document.createElement('span');
      address.className='provider-identity-kind';
      address.textContent=selected.address;
      detail.append(address);
    }
    const {sourceUrl,facilitySourceUrl,facilitySourceLabel}=selected.supplemental || {};
    const roster=selected.roster;
    const sources=new Map([[sourceUrl,clinicSupplementLabel(selected)],[facilitySourceUrl,facilitySourceLabel]]);
    if (roster) {
      sources.set(roster.sourceUrl,roster.checkedOn+' '+roster.sourceLabel+' 등록 확인');
      if(roster.boardUrl)sources.set(roster.boardUrl,roster.boardLabel);
    }
    for (const [url,label] of sources) {
      if (!url || !label) continue;
      const source=document.createElement('a');
      source.className='provider-source';
      source.href=url;
      source.target='_blank';
      source.rel='noopener noreferrer';
      source.textContent=label;
      detail.append(source);
    }
  }

  showStation(station) {
    this.survey.selected=null;
    this.survey.roomChoiceIds=[];
    const name=metroStationName(station);
    const lines=new Set(station.lines.map(line=>line.name));
    const site=this.stationCandidates?.find(candidate=>candidate.name===name &&
      candidate.coordinate.every((v,i)=>v===station.coordinate[i]));
    if(site)for(const line of site.lines)lines.add(line);
    const detail=[name,...lines];
    if(site?.traffic){
      const volume=trafficVolume(site.traffic);
      detail.push(Number.isFinite(site.traffic.dailyEvents)?'승하차 '+volume:volume,trafficCoverage(site.traffic));
    }
    this.groupIndexes=[];this.stationLabel=detail.filter(Boolean).join(' · ');this.updateDetails();
  }

  inspectSceneRows(rows) {
    this.survey.selected=null;
    this.survey.roomChoiceIds=[];
    const indexes=rows.map(row=>this.rows.indexOf(row)).filter(i=>i>=0);
    if (indexes.length===1) this.dispatchEvent(new CustomEvent('guide-place',{bubbles:true,detail:{index:indexes[0]}}));
    else if (indexes.length) { this.stationLabel='';this.groupIndexes=indexes;this.updateDetails(); }
  }

  activate(target, mouseClick) {
    const hit=target.closest('button,[data-clinic-group],[data-clinic-metro],[data-shop-pin],[data-room-pin],[data-commercial-footprint],[data-catchment-pin],[data-broker-pin],[data-use-pin],[data-rental-pin]');
    if (!hit || !this.contains(hit) || !this.nav.mapView) return;
    this.hideMarkerPreview();
    if(hit.hasAttribute('data-broker-switch')){this.brokers.toggle();return;}
    if(hit.hasAttribute('data-use-switch')){this.uses.toggle();return;}
    if(hit.hasAttribute('data-recommended-choice')){this.uses.focus(hit.dataset.recommendedChoice,false);return;}
    if(hit.hasAttribute('data-recommended-retry')){this.uses.reset();this.uses.enabled=true;this.uses.ensure();return;}
    if(hit.hasAttribute('data-open-offices')){this.dispatchEvent(new CustomEvent('guide-open-offices',{bubbles:true}));return;}
    if(hit.hasAttribute('data-use-close')){this.uses.clear();return;}
    if(hit.hasAttribute('data-use-retry')){this.uses.failed=false;this.uses.ensure();return;}
    if(hit.hasAttribute('data-broker-close')){this.brokers.dismiss(true);return;}
    if(hit.hasAttribute('data-broker-retry')){this.brokers.retry();return;}
    if(hit.hasAttribute('data-broker-choice')){
      const row=this.brokers.choices.find(r=>r.id===hit.dataset.brokerChoice);
      if(row)this.brokers.choose([row]);
      return;
    }
    if(hit.hasAttribute('data-catchment-clear')) {
      this.dispatchEvent(new CustomEvent('guide-place',{bubbles:true,detail:{index:this.selectedIndex}}));return;
    }
    if(hit.hasAttribute('data-catchment-retry')) {
      this.catchment.select(this.selectedOperatingPlace,this.radius,true);this.updateCatchmentPanel();return;
    }
    if(hit.hasAttribute('data-shop-switch')) {this.survey.toggleShops();return;}
    if(hit.hasAttribute('data-clear-walk')) {this.clearFieldWalk();return;}
    if(hit.hasAttribute('data-shop-retry')) {this.survey.state='idle';this.survey.ensureShops();return;}
    if(hit.hasAttribute('data-room-pick')) {this.survey.togglePick();return;}
    if(hit.hasAttribute('data-room-at-center')) {
      const v=this.nav.mapView;
      this.survey.pick(this.mode3d.scene?.getView().center || mapProjection.toLL(v.x+v.w/2,v.y+v.w*v.ratio/2));
      return;
    }
    if (hit.dataset.mode==='3d') {this.mode3d.open();return;}
    if (hit.dataset.mode==='2d') {if(this.mode3d.active)this.mode3d.close();return;}
    if (hit.hasAttribute('data-near')) {this.mode3d.focusBuildings();return;}
    if (hit.hasAttribute('data-zoom')) {
      if (this.mode3d.active) {this.mode3d.scene?.zoomBy(Number(hit.dataset.zoom)<1?1:-1);return;}
      this.nav.mapView=zoomMapView(this.nav.mapView,Number(hit.dataset.zoom));this.draw();return;
    }
    if (hit.hasAttribute('data-fit')) {
      this.nav.mapView=fitOpeningMap(this.focusCircle(),this.dimensions());this.showMap();return;
    }
    if(mouseClick && this.surface.contains(hit) && this.nav.mapDidDrag)return;
    if(hit.hasAttribute('data-rental-pin')) {
      const group=this.rentalPins?.groups[Number(hit.dataset.rentalPin)];
      if(group)this.rentalPins.onPick(group);
      return;
    }
    if(hit.hasAttribute('data-use-pin')){
      const row=this.uses.data?.items.find(r=>r.id===hit.dataset.usePin);
      if(row)this.uses.select(row);
      return;
    }
    if(hit.hasAttribute('data-broker-pin')){
      const group=this.brokers.groups[Number(hit.dataset.brokerPin)];
      if(group)this.brokers.choose(group.rows);
      return;
    }
    if(hit.hasAttribute('data-catchment-pin')) {
      this.inspectCatchment(catchmentGroups(this.catchment.state)[Number(hit.dataset.catchmentPin)]);return;
    }
    if(hit.hasAttribute('data-room-pin') || hit.hasAttribute('data-shop-pin')) {
      const isRoom=hit.hasAttribute('data-room-pin');
      const items=isRoom?this.survey.mapState.rooms:this.survey.data?.areas;
      const match=items?.find(row=>String(row.id)===(isRoom?hit.dataset.roomPin:hit.dataset.shopPin));
      if (match)this.survey.inspect(match,isRoom);
      return;
    }
    if (hit.hasAttribute('data-room-choice')) {
      const room=this.survey.rooms.find(r=>r.id===hit.dataset.roomChoice);
      if (room)this.survey.inspect(room,true);
      return;
    }
    if(hit.hasAttribute('data-commercial-footprint')) {
      this.survey.selected=null;
      this.survey.roomChoiceIds=[];
      this.groupIndexes=[];this.stationLabel=hit.dataset.clinicPreview;this.updateDetails();return;
    }
    if (hit.hasAttribute('data-clinic-metro')) {
      const station=this.transit?.stations.find(s=>s.id===hit.dataset.clinicMetro);
      if(station)this.showStation(station);
      return;
    }
    let index=Number(hit.dataset.place);
    if(hit.hasAttribute('data-clinic-group')) {
      this.survey.selected=null;
      this.survey.roomChoiceIds=[];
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

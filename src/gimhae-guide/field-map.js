import {clinicSvg} from '../clinic-map.js';
import {clinicDateLabel} from '../clinic-marker-label.js';
import {validCoordinate} from '../clinic-notebook.js';
import {createMapNavigation, mapProjection, resizeMapView, visibleMapTiles, zoomMapView} from '../map.js';
import {OpeningMapScene} from '../opening-guide/linked-map-3d.js';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from '../opening-guide/linked-map-view.js';
import {BrokerMapLayer} from '../opening-guide/broker-map.js';
import {FieldBuildingLayer} from './field-building-layer.js';
import {catchmentGroups,catchmentGroupLabel,catchmentSvg} from '../clinic-catchment-overlay.js';
import {loadRegionalRoads,roadBackdropUrl,visibleRoadPaths} from './road-backdrop.js';
import '../clinic-map.css';
import '../opening-guide/linked-map.css';
import '../opening-guide/field-walk.css';
import './field-map.css';

function svgNode(tag, attrs = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

function landmark(coordinate, name, view, school = false) {
  const [x, y] = mapProjection.toXY(...coordinate);
  const group = svgNode('g', {transform: `translate(${x} ${y}) scale(${view.w / view.pixelWidth})`,
    class: school ? 'gim-school-point' : 'gim-station-point'});
  const title = svgNode('title');
  title.textContent = name;
  const text = svgNode('text', {x: 0, y: -13, 'text-anchor': 'middle'});
  text.textContent = name;
  const shape = svgNode('path', {d: school ? 'M-8 6V-2L0 -8L8 -2V6H2V0H-2V6Z' : 'M0 -8L8 0 0 8 -8 0Z'});
  group.append(title, shape, text);
  return group;
}

class GimhaeFieldMap extends HTMLElement {
  constructor() {
    super();
    this.mode3d = new OpeningMapScene(this);
    this.nav = createMapNavigation(zoomMapView, {rightDrag: true});
    this.nav.renderMap = () => this.queueDraw();
    this.rows = [];
    this.active = true;
    this.brokers = new BrokerMapLayer(this, async () => this.brokerRows || []);
    this.uses = new FieldBuildingLayer(this);
    this.showCatchment = true;
    this.tileFailures = new Set();
    this.selectedIndex = -1;
  }

  connectedCallback() {
    this.innerHTML = `
      <div class="olmap-bar"><span data-caption></span><div class="olmap-tools">
        <div class="olmap-modes" role="group" aria-label="지도 보기">
          <button type="button" data-mode="2d" aria-pressed="true">2D</button><button type="button" data-mode="3d" aria-pressed="false">3D</button>
        </div>
        <button type="button" data-near hidden>건물 가까이</button>
        <button type="button" data-zoom=".7" aria-label="지도 확대">＋</button><button type="button" data-zoom="1.43" aria-label="지도 축소">−</button>
        <button type="button" data-fit>반경 맞춤</button>
        <button type="button" data-broker-switch hidden aria-pressed="true">중개사</button>
        <button type="button" data-use-switch hidden aria-pressed="true">건물 용도</button>
        <button type="button" data-apt-switch hidden aria-pressed="true">기관 배후단지</button>
      </div></div>
      <div class="olmap-frame">
        <svg class="olmap-surface" role="group" aria-label="역과 주변 의료기관 지도" tabindex="0">
          <g data-local-roads aria-hidden="true"></g><g data-tiles></g><g data-ring aria-hidden="true"></g><g data-walk aria-hidden="true"></g><g data-landmarks></g><g data-use-pins></g><g data-use-ranked></g><g data-broker-pins></g><g data-catchment-layer></g><g data-points></g><g data-broker-priority></g><g data-use-priority></g><g data-highlight></g>
        </svg>
        <div class="olmap-scene" data-scene hidden></div>
        <div class="gim-marker-preview" role="tooltip" hidden></div>
        <section class="olmap-broker-contact" data-use-detail aria-label="선택한 건물 용도" hidden>
          <header><strong aria-live="polite"></strong><button type="button" data-use-close>닫기</button></header>
          <p data-use-address></p><p data-use-record></p>
        </section>
        <section class="olmap-broker-contact" data-broker-contact aria-label="지도에서 선택한 중개사무소" hidden>
          <header><strong aria-live="polite" tabindex="-1"></strong><button type="button" data-broker-close>닫기</button></header>
          <div data-broker-body></div>
        </section>
        <a class="olmap-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a>
      </div>
      <div class="gim-map-key" aria-label="지도 범례"><span data-anchor-key>◆ 역</span><span data-school-key hidden></span><span>한 · 한의원</span><span>의 · 정형·통증 의원</span><span>붉은 테두리 · 연내 개설</span><span>회색 점선 · 폐업</span></div>
      <p class="olmap-gesture-hint"><span class="olmap-mouse-hint">휠 확대·축소 · 드래그 이동<span class="olmap-rotate-hint"> · 오른쪽 드래그 회전</span></span><span class="olmap-touch-hint">한 손가락 이동 · 두 손가락 확대·축소<span class="olmap-rotate-hint">·회전</span></span></p>
      <span class="gim-map-key" data-broker-status role="status"></span><button type="button" data-broker-retry hidden>중개사 다시 보기</button>
      <p class="olmap-notice" role="status"></p><a class="gim-road-source" data-road-source hidden>표시 도로 자료 내려받기 · ODbL 1.0</a>
      <button type="button" data-road-retry hidden>저장 도로 다시 불러오기</button>
      <div class="gim-map-choices" aria-live="polite" hidden></div><p class="gim-apt-note" role="status" hidden></p>`;
    this.surface = this.querySelector('.olmap-surface');
    const anchorLabel = this.getAttribute('anchor-label') || '역';
    this.surface.setAttribute('aria-label', anchorLabel+'과 주변 의료기관 지도');
    this.querySelector('[data-anchor-key]').textContent = '◆ '+anchorLabel;
    this.frame = this.querySelector('.olmap-frame');
    this.tiles = this.querySelector('[data-tiles]');
    this.roadLayer = this.querySelector('[data-local-roads]');
    this.roadRegion = this.closest('.namhae')?'namhae':'gimhae';
    this.roadsSignature = '';
    this.choices = this.querySelector('.gim-map-choices');
    this.preview = this.querySelector('.gim-marker-preview');
    this.listeners = new AbortController();
    const listen = (target, type, fn, options = {}) => target.addEventListener(type, fn, {...options, signal: this.listeners.signal});
    listen(this,'guide-broker',()=>{if(this.brokers.choices.length)this.uses.clear();});
    for (const type of ['pointerover','focusin']) listen(this.frame,type,event=>{
      if(event.pointerType==='touch')return;
      this.showMarkerPreview(event.target.closest('[data-clinic-preview]'));
    });
    for (const type of ['pointerout','focusout']) listen(this.frame,type,event=>{
      if(this.previewMarker && !this.previewMarker.contains(event.relatedTarget))this.hideMarkerPreview();
    });
    for (const type of ['pointerdown','wheel']) listen(this.frame,type,()=>this.hideMarkerPreview(),{capture:true,passive:true});
    listen(this,'keydown',e=>{if(e.key==='Escape'){this.hideMarkerPreview();this.brokers.dismiss();this.uses.clear();}});
    for (const [type, method] of Object.entries({pointerdown: 'onMapPointerDown', pointermove: 'onMapPointerMove',
      pointerup: 'onMapPointerUp', pointercancel: 'onMapPointerCancel', lostpointercapture: 'onMapPointerCancel'})) {
      listen(this.surface, type, event => this.nav[method](event));
    }
    listen(this.surface, 'wheel', event => this.nav.onMapWheel(event), {passive: false});
    // Windows may open its context menu at the release point outside a rotated map.
    let rightDrag = false;
    listen(document, 'pointerdown', event => {
      rightDrag = event.button === 2 && this.frame.contains(event.target);
    }, {capture: true});
    listen(document, 'contextmenu', event => {
      if (this.frame.contains(event.target) || (rightDrag && event.button === 2)) event.preventDefault();
      rightDrag = false;
    }, {capture: true});
    listen(window, 'blur', () => { rightDrag = false; });
    listen(this.tiles, 'error', event => {
      if (event.target.localName !== 'image')return;
      this.tileFailures.add(event.target.getAttribute('href'));
      event.target.setAttribute('visibility','hidden');
      if(!this.mode3d.active)this.queueDraw();
    }, {capture: true});
    listen(this.tiles, 'load', event => {
      if(event.target.localName==='image' && this.tileFailures.delete(event.target.getAttribute('href'))){
        event.target.removeAttribute('visibility');
        if(!this.mode3d.active)this.queueDraw();
      }
    }, {capture: true});
    listen(this, 'click', event => this.activate(event));
    listen(this.surface, 'keydown', event => {
      if (event.target.closest('[data-clinic-group],[data-broker-pin],[data-use-pin],[data-catchment-pin]') && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        this.activate(event);
      }
      const view = this.nav.mapView;
      const direction = {ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0]}[event.key];
      if (event.target === this.surface && view && direction) {
        event.preventDefault();
        this.nav.mapView = {...view, x: view.x + direction[0] * view.w / 5,
          y: view.y + direction[1] * view.w * view.ratio / 5};
        this.draw();
      }
    });
    this.resize = new ResizeObserver(() => {
      if (this.mode3d.scene) this.mode3d.scene.resize();
      else this.showMap();
    });
    this.resize.observe(this.frame);
    this.showMap();
  }

  disconnectedCallback() {
    this.hideMarkerPreview();
    this.listeners.abort();
    this.resize.disconnect();
    this.mode3d.close('', false);
    this.nav.onMapPointerCancel();
    cancelAnimationFrame(this.frameId);
    this.frameId = null;
    this.tileFailures.clear();
  }

  setSelection(site, rows, radius, selectedId, school, {offices,buildings,catchment,walk} = {}) {
    const changed = this.site?.id !== site?.id || this.radius !== radius || this.site?.boundary?.bounds !== site?.boundary?.bounds;
    const previous = this.rows[this.selectedIndex]?.id;
    this.site = site;
    this.rows = Array.from(rows || []);
    this.selectedIndex = this.rows.findIndex(row => row.id === selectedId);
    this.school = school;
    const schoolKey = this.querySelector('[data-school-key]');
    schoolKey.hidden = !school;
    schoolKey.textContent = school ? '⌂ '+school.name+' · 2D' : '';
    this.radius = radius;
    const selected = this.rows[this.selectedIndex];
    this.fieldWalk=selected && walk?.length>=2 && walk.every(validCoordinate) ? walk : [];
    this.housing = selected && catchment ? {center:selected.coordinate,radiusM:catchment.radiusM,result:catchment} : null;
    this.querySelector('[data-apt-switch]').hidden = !this.housing;
    this.setCatchmentState();
    this.querySelector('.gim-apt-note').hidden = true;
    this.hideMarkerPreview();
    if(changed || this.buildingRows!==buildings) {
      if(changed)this.uses.clear();
      this.buildingRows=buildings;
      this.uses.setRows(buildings);
    }
    const brokerSwitch = this.querySelector('[data-broker-switch]');
    brokerSwitch.hidden = !offices?.length;
    this.querySelector('[data-broker-status]').hidden = brokerSwitch.hidden;
    if (changed || this.brokerRows !== offices) {
      this.brokers.reset();
      this.brokerRows = offices;
      this.brokers.rows = offices || [];
      this.brokers.ready = true;
      this.brokers.updateControls();
    }
    if (this.choices) { this.choices.replaceChildren(); this.choices.hidden = true; }
    if (changed) {
      this.streetStop=null;
      this.nav.onMapPointerCancel();
      this.circle = site?.boundary || openingMapRadius(site?.coordinate, radius);
      this.nav.mapView = null;
      this.mode3d.message = '';
    } else if (previous !== selectedId) {
      this.brokers.dismiss();
      this.nav.mapView = revealOpeningPlace(this.nav.mapView, this.rows[this.selectedIndex]?.coordinate);
    }
    this.showMap();
  }

  showStreet(item) {
    if (!item || !validCoordinate(item.coordinate)) return;
    if (item.role==='building') {
      this.streetStop=null;
      this.uses.focus(item.id);
    } else {
      this.streetStop=item;
      this.uses.clear();
      this.nav.mapView=fitOpeningMap(openingMapRadius(item.coordinate,170),this.dimensions());
      this.frame.scrollIntoView({block:'center'});
    }
    this.showMap();
  }

  dimensions() {
    return this.frame.getBoundingClientRect();
  }

  showMap() {
    if (!this.isConnected || !this.frame || !this.circle) return;
    const dims = this.dimensions();
    if (dims.width < 1 || dims.height < 1) return;
    const view = this.nav.mapView;
    if (!view) this.nav.mapView = fitOpeningMap(this.circle, dims);
    else if (view.pixelWidth !== dims.width || Math.abs(view.ratio - dims.height / dims.width) > .001) {
      this.nav.mapView = resizeMapView(view, dims);
    }
    const boundary = this.site.boundary;
    const scope = boundary ? '등록주소·대표점 기준' : '반경 '+this.radius.toLocaleString('ko-KR')+'m';
    this.querySelector('[data-caption]').textContent = this.site.name+' · '+scope+' · 의료기관 '+this.rows.length+'곳';
    this.querySelector('[data-fit]').textContent = boundary ? '구역 맞춤' : '반경 맞춤';
    this.querySelector('[data-anchor-key]').textContent = boundary ? '선택 구역 경계' : '◆ '+(this.getAttribute('anchor-label') || '역');
    if (this.mode3d.active) {
      this.mode3d.syncCamera();
      this.mode3d.syncOverlay();
      this.brokers.drawScene?.();
      this.uses.renderScene?.();
    } else this.draw();
    this.updateNotice();
  }

  updateMode() {
    const active = this.mode3d.active;
    this.classList.toggle('olmap-is-3d', active);
    this.querySelector('[data-scene]').hidden = !active;
    this.querySelector('[data-near]').hidden = !active;
    for (const btn of this.querySelectorAll('[data-mode]')) {
      btn.setAttribute('aria-pressed', String((btn.dataset.mode === '3d') === active));
    }
    this.updateNotice();
  }

  updateNotice() {
    const message = this.mode3d.active ? Object.values(this.mode3d.status).filter(Boolean) : [
      this.mode3d.message,
      this.tileFailures.size && this.roadMessage,
    ].filter(Boolean);
    this.querySelector('.olmap-notice').textContent = message.join(' ');
    const local = !this.mode3d.active && this.tileFailures.size>0;
    this.querySelector('[data-road-source]').hidden = !local || !this.roadPack;
    this.querySelector('[data-road-retry]').hidden = !local || !this.roadsFailed;
  }

  queueDraw() {
    if (this.frameId) return;
    this.frameId = requestAnimationFrame(() => { this.frameId = null; this.draw(); });
  }

  showMarkerPreview(marker) {
    if(!marker || marker===this.previewMarker)return;
    this.previewMarker=marker;
    this.preview.textContent=marker.dataset.clinicPreview;
    this.preview.hidden=false;
    const dot=marker.getBoundingClientRect(), box=this.frame.getBoundingClientRect();
    const x=dot.left+dot.width/2-box.left-this.preview.offsetWidth/2;
    this.preview.style.left=Math.max(4,Math.min(box.width-this.preview.offsetWidth-4,x))+'px';
    const y=dot.top-box.top-this.preview.offsetHeight-6;
    this.preview.style.top=Math.max(4,Math.min(box.height-this.preview.offsetHeight-4,y<4?dot.bottom-box.top+4:y))+'px';
  }

  hideMarkerPreview() {
    this.previewMarker=null;
    if(this.preview)this.preview.hidden=true;
  }

  drawLocalRoads(view){
    if(!this.tileFailures.size){
      if(this.roadsSignature)this.roadLayer.replaceChildren();
      this.roadsSignature='';
      this.roadMessage='';
      return;
    }
    if(!this.roadPack){
      this.roadMessage=this.roadsFailed ? '도로 타일과 저장 도로를 불러오지 못했습니다. 기관·경계는 등록 좌표에 표시합니다.'
        : '도로 타일 연결이 지연되어 지역 도로 자료를 불러오는 중입니다.';
      if(!this.roadsLoading && !this.roadsFailed){
        this.roadsLoading=true;
        loadRegionalRoads(this.roadRegion).then(pack=>{this.roadPack=pack;},()=>{this.roadsFailed=true;}).finally(()=>{
          this.roadsLoading=false;
          if(this.isConnected)this.queueDraw();
        });
      }
      return;
    }
    const key=[view.x,view.y,view.w,view.ratio,view.pixelWidth].join('/');
    if(this.roadsSignature===key)return;
    this.roadsSignature=key;
    const roads=visibleRoadPaths(this.roadPack,view);
    this.roadLayer.replaceChildren(...roads.map(({kind,d})=>svgNode('path',{d,class:'gim-road-'+kind})));
    const area=this.roadRegion==='gimhae'?'김해':'남해';
    const stamp=this.roadPack.asOf;
    this.roadMessage=roads.length ? '타일이 비어 있는 곳에 '+area+' 일대의 저장 도로를 표시합니다. © OpenStreetMap 기여자 · '+stamp
      : area+' 일대 저장 자료에서 현재 배율과 화면에 표시할 도로가 없습니다. © OpenStreetMap 기여자 · '+stamp;
    const source=this.querySelector('[data-road-source]');
    source.href=roadBackdropUrl(this.roadRegion);
    source.download=this.roadRegion+'-osm-roads-'+stamp+'.json';
  }

  setCatchmentState(){
    this.catchment = {state:this.showCatchment ? this.housing : null};
    this.querySelector('[data-apt-switch]').setAttribute('aria-pressed',String(this.showCatchment));
  }

  inspectCatchment(group){
    if(!group?.length)return;
    this.hideMarkerPreview();
    const note=this.querySelector('.gim-apt-note');
    note.textContent=catchmentGroupLabel(group);
    note.hidden=false;
  }

  draw() {
    const view = this.nav.mapView;
    if (!this.isConnected || this.mode3d.active || !view) return;
    this.hideMarkerPreview();
    this.surface.setAttribute('viewBox', [view.x, view.y, view.w, view.w * view.ratio].join(' '));
    const existing = new Map([...this.tiles.children].map(tile => [tile.getAttribute('href'), tile]));
    for (const {href, x, y, width, height} of visibleMapTiles(view,'osm',true)) {
      if (existing.delete(href)) continue;
      this.tiles.append(svgNode('image', {href, x, y, width, height, preserveAspectRatio: 'none'}));
    }
    for (const [key, tile] of existing) { tile.remove(); this.tileFailures.delete(key); }
    this.drawLocalRoads(view);
    const boundary = this.site.boundary;
    this.querySelector('[data-ring]').replaceChildren(boundary
      ? svgNode('path',{d:boundary.path,class:'gim-area-boundary','fill-rule':'evenodd'})
      : svgNode('polygon',{class:'clinic-radius',points:this.circle.points.map(p=>p.join(',')).join(' ')}));
    this.querySelector('[data-walk]').replaceChildren(...(this.fieldWalk?.length ? [
      svgNode('polyline',{class:'field-walk-line',points:this.fieldWalk.map(p=>mapProjection.toXY(...p).join(',')).join(' ')})
    ] : []));
    this.brokers.draw(view);
    this.uses.draw(view);
    this.querySelector('[data-catchment-layer]').innerHTML=catchmentSvg(this.catchment?.state,view,mapProjection);
    const marks = boundary ? [] : [landmark(this.site.coordinate, this.site.name, view)];
    if (this.streetStop) marks.push(landmark(this.streetStop.coordinate,this.streetStop.name,view));
    if (this.school && validCoordinate([this.school.lng, this.school.lat])) {
      marks.push(landmark([this.school.lng, this.school.lat], this.school.name, view, true));
    }
    this.querySelector('[data-landmarks]').replaceChildren(...marks);
    const selected = this.rows[this.selectedIndex];
    const {markup, groups} = clinicSvg({active: true, points: this.rows, selectedPoint: selected}, view, mapProjection);
    this.groups = groups;
    this.querySelector('[data-points]').innerHTML = markup;
    const highlight = this.querySelector('[data-highlight]');
    highlight.replaceChildren();
    if (selected) {
      const [cx, cy] = mapProjection.toXY(...selected.coordinate);
      highlight.append(svgNode('circle', {cx, cy, r: 17 * view.w / view.pixelWidth, class: 'gim-active-point'}));
    }
    this.updateNotice();
  }

  inspectSceneRows(rows) {
    if (rows.length === 1) return this.selectFacility(rows[0].id);
    this.choices.replaceChildren();
    this.choices.hidden = false;
    const text = document.createElement('strong');
    text.textContent = `이 위치의 의료기관 ${rows.length}곳`;
    this.choices.append(text);
    for (const row of rows) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.facility = row.id;
      btn.textContent = row.name + ' · ' + clinicDateLabel(row, true);
      this.choices.append(btn);
    }
  }

  selectFacility(id) {
    this.brokers.dismiss();
    this.uses.clear();
    this.choices.hidden = true;
    this.dispatchEvent(new CustomEvent('gimhae-facility', {bubbles: true, detail: id}));
  }

  activate(event) {
    const hit = event.target.closest('button,[data-clinic-group],[data-broker-pin],[data-use-pin],[data-catchment-pin]');
    if (!hit) return;
    if (hit.dataset.mode === '3d') return this.mode3d.open();
    if (hit.dataset.mode === '2d' && this.mode3d.active) return this.mode3d.close();
    if (hit.hasAttribute('data-broker-switch')) return this.brokers.toggle();
    if (hit.hasAttribute('data-use-switch')) return this.uses.toggle();
    if (hit.hasAttribute('data-use-close')) return this.uses.clear();
    if (hit.hasAttribute('data-road-retry')) {this.roadsFailed=false;return this.draw();}
    if (hit.hasAttribute('data-apt-switch')) {
      this.showCatchment=!this.showCatchment;
      this.setCatchmentState();
      this.querySelector('.gim-apt-note').hidden=true;
      return this.showMap();
    }
    if (hit.hasAttribute('data-broker-close')) return this.brokers.dismiss(true);
    if (hit.hasAttribute('data-broker-choice')) {
      const choice = this.brokers.choices.find(row=>row.id===hit.dataset.brokerChoice);
      if (choice) this.brokers.choose([choice]);
      return;
    }
    if (hit.hasAttribute('data-near')) return this.mode3d.focusBuildings();
    if (hit.hasAttribute('data-fit')) {
      this.nav.mapView = null;
      return this.showMap();
    }
    if (hit.dataset.zoom) {
      const factor = Number(hit.dataset.zoom);
      if (this.mode3d.active) return this.mode3d.scene?.zoomBy(factor < 1 ? 1 : -1);
      this.nav.mapView = zoomMapView(this.nav.mapView, factor);
      return this.draw();
    }
    if (hit.dataset.facility) return this.selectFacility(hit.dataset.facility);
    if (event.type === 'click' && event.detail !== 0 && this.nav.mapDidDrag) return;
    if (hit.hasAttribute('data-catchment-pin')) {
      return this.inspectCatchment(catchmentGroups(this.catchment.state)[Number(hit.dataset.catchmentPin)]);
    }
    if (hit.hasAttribute('data-use-pin')) {
      const row=this.uses.data.items.find(r=>r.id===hit.dataset.usePin);
      if(row)this.uses.select(row);
      return;
    }
    if (hit.hasAttribute('data-broker-pin')) {
      const group=this.brokers.groups[Number(hit.dataset.brokerPin)];
      if (group) this.brokers.choose(group.rows);
      return;
    }
    const group = this.groups?.[hit.dataset.clinicGroup];
    if (group) this.inspectSceneRows(group.rows);
  }
}

if (!customElements.get('gimhae-field-map')) customElements.define('gimhae-field-map', GimhaeFieldMap);

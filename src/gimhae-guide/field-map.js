import {clinicSvg} from '../clinic-map.js';
import {clinicDateLabel} from '../clinic-marker-label.js';
import {validCoordinate} from '../clinic-notebook.js';
import {createMapNavigation, mapProjection, resizeMapView, visibleMapTiles, zoomMapView} from '../map.js';
import {OpeningMapScene} from '../opening-guide/linked-map-3d.js';
import {fitOpeningMap, openingMapRadius, revealOpeningPlace} from '../opening-guide/linked-map-view.js';
import '../clinic-map.css';
import '../opening-guide/linked-map.css';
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
      </div></div>
      <div class="olmap-frame">
        <svg class="olmap-surface" role="group" aria-label="역과 주변 의료기관 지도" tabindex="0">
          <g data-tiles></g><g data-ring aria-hidden="true"></g><g data-landmarks></g><g data-points></g><g data-highlight></g>
        </svg>
        <div class="olmap-scene" data-scene hidden></div>
        <a class="olmap-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a>
      </div>
      <div class="gim-map-key" aria-label="지도 범례"><span data-anchor-key>◆ 역</span><span data-school-key hidden></span><span>한 · 한의원</span><span>의 · 정형·통증 의원</span><span>붉은 테두리 · 연내 개설</span><span>회색 점선 · 폐업</span></div>
      <p class="olmap-gesture-hint"><span class="olmap-mouse-hint">휠 확대·축소 · 드래그 이동<span class="olmap-rotate-hint"> · 오른쪽 드래그 회전</span></span><span class="olmap-touch-hint">한 손가락 이동 · 두 손가락 확대·축소<span class="olmap-rotate-hint">·회전</span></span></p>
      <p class="olmap-notice" role="status"></p><div class="gim-map-choices" aria-live="polite" hidden></div>`;
    this.surface = this.querySelector('.olmap-surface');
    const anchorLabel = this.getAttribute('anchor-label') || '역';
    this.surface.setAttribute('aria-label', anchorLabel+'과 주변 의료기관 지도');
    this.querySelector('[data-anchor-key]').textContent = '◆ '+anchorLabel;
    this.frame = this.querySelector('.olmap-frame');
    this.tiles = this.querySelector('[data-tiles]');
    this.choices = this.querySelector('.gim-map-choices');
    this.listeners = new AbortController();
    const listen = (target, type, fn, options = {}) => target.addEventListener(type, fn, {...options, signal: this.listeners.signal});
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
      if (event.target.localName === 'image') this.tileFailures.add(event.target.getAttribute('href'));
      this.updateNotice();
    }, {capture: true});
    listen(this, 'click', event => this.activate(event));
    listen(this.surface, 'keydown', event => {
      if (event.target.closest('[data-clinic-group]') && ['Enter', ' '].includes(event.key)) {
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
    this.listeners.abort();
    this.resize.disconnect();
    this.mode3d.close('', false);
    this.nav.onMapPointerCancel();
    cancelAnimationFrame(this.frameId);
    this.frameId = null;
    this.tileFailures.clear();
  }

  setSelection(site, rows, radius, selectedId, school) {
    const changed = this.site?.id !== site?.id || this.radius !== radius;
    const previous = this.rows[this.selectedIndex]?.id;
    this.site = site;
    this.rows = Array.from(rows || []);
    this.selectedIndex = this.rows.findIndex(row => row.id === selectedId);
    this.school = school;
    const schoolKey = this.querySelector('[data-school-key]');
    schoolKey.hidden = !school;
    schoolKey.textContent = school ? '⌂ '+school.name+' · 2D' : '';
    this.radius = radius;
    if (this.choices) { this.choices.replaceChildren(); this.choices.hidden = true; }
    if (changed) {
      this.nav.onMapPointerCancel();
      this.circle = openingMapRadius(site?.coordinate, radius);
      this.nav.mapView = null;
      this.mode3d.message = '';
    } else if (previous !== selectedId) {
      this.nav.mapView = revealOpeningPlace(this.nav.mapView, this.rows[this.selectedIndex]?.coordinate);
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
    this.querySelector('[data-caption]').textContent = `${this.site.name} · 반경 ${this.radius.toLocaleString('ko-KR')}m · ${this.rows.length}곳`;
    if (this.mode3d.active) {
      this.mode3d.syncCamera();
      this.mode3d.syncOverlay();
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
      this.tileFailures.size && '일부 배경 타일을 불러오지 못했습니다. 기준점과 기관은 등록 좌표에 표시합니다.',
    ].filter(Boolean);
    this.querySelector('.olmap-notice').textContent = message.join(' ');
  }

  queueDraw() {
    if (this.frameId) return;
    this.frameId = requestAnimationFrame(() => { this.frameId = null; this.draw(); });
  }

  draw() {
    const view = this.nav.mapView;
    if (!this.isConnected || this.mode3d.active || !view) return;
    this.surface.setAttribute('viewBox', [view.x, view.y, view.w, view.w * view.ratio].join(' '));
    const existing = new Map([...this.tiles.children].map(tile => [tile.getAttribute('href'), tile]));
    for (const {href, x, y, width, height} of visibleMapTiles(view)) {
      if (existing.delete(href)) continue;
      this.tiles.append(svgNode('image', {href, x, y, width, height, preserveAspectRatio: 'none'}));
    }
    for (const [key, tile] of existing) { tile.remove(); this.tileFailures.delete(key); }
    this.querySelector('[data-ring]').replaceChildren(svgNode('polygon', {class: 'clinic-radius', points: this.circle.points.map(p => p.join(',')).join(' ')}));
    const marks = [landmark(this.site.coordinate, this.site.name, view)];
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
    this.choices.hidden = true;
    this.dispatchEvent(new CustomEvent('gimhae-facility', {bubbles: true, detail: id}));
  }

  activate(event) {
    const hit = event.target.closest('button,[data-clinic-group]');
    if (!hit) return;
    if (hit.dataset.mode === '3d') return this.mode3d.open();
    if (hit.dataset.mode === '2d' && this.mode3d.active) return this.mode3d.close();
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
    const group = this.groups?.[hit.dataset.clinicGroup];
    if (group) this.inspectSceneRows(group.rows);
  }
}

if (!customElements.get('gimhae-field-map')) customElements.define('gimhae-field-map', GimhaeFieldMap);

import {buildingFocusCamera} from '../building-focus.js';
import {validCoordinate} from '../clinic-notebook.js';
import {createSurveySceneMarkers} from './linked-map-survey.js';

export class OpeningMapScene {
  constructor(host, loadEngine = () => import('./linked-map-engine.js')) {
    this.host = host;
    this.loadEngine = loadEngine;
    this.orientation = {bearing:0, pitch:48};
    this.status = {};
    this.message = '';
    this.request = null;
    this.scene = null;
  }

  get active() { return Boolean(this.request); }

  async open() {
    const host = this.host;
    if (this.active || !host.nav.mapView) return;
    const request = new AbortController();
    this.request = request;
    this.status = {building:'3D 지도를 불러오는 중입니다.'};
    this.message = '';
    const stage = document.createElement('div');
    stage.className = 'olmap-scene-canvas';
    host.querySelector('[data-scene]').replaceChildren(stage);
    host.updateMode();
    const isCurrent = () => this.request === request;
    const fail = message => {
      if (isCurrent()) this.close(message+' 2D 지도로 돌아왔습니다.');
    };
    const timer = setTimeout(() => fail('3D 지도 응답이 지연되고 있습니다.'), 20000);
    try {
      const engine = await this.loadEngine();
      if (!isCurrent()) return;
      this.engine = engine;
      const {width,height} = host.dimensions();
      const camera = engine.svgViewToCamera(host.nav.mapView,width,height);
      const created = await engine.createSample3D({
        container:stage, ...camera, ...this.orientation,
        signal:request.signal, terrainMode:'real', baseMapProvider:'osm',
        buildingRoot:new URL('../data/buildings/',document.baseURI).href,
        isPicking:()=>Boolean(host.survey?.picking),
        onMapPoint:point=>{if(isCurrent())host.survey?.pick(point);},
        createSurveyOverlay:(map,Marker,clearHover)=>{
          const survey=createSurveySceneMarkers(map,Marker,clearHover,(item,room)=>{
            if(isCurrent())host.survey.inspect(item,room);
          });
          const removeBrokers=host.brokers?.attachScene(map,Marker,clearHover);
          const removeUses=host.uses?.attachScene(map,Marker,clearHover);
          const removeRentals=host.rentalPins?.attachScene(map,Marker,clearHover);
          return {update:survey.update,destroy(){removeRentals?.();removeBrokers?.();removeUses?.();survey.destroy();}};
        },
        onError:error=>fail(error?.message || '3D 화면을 유지할 수 없습니다.'),
        onBuildingsStatus:status=>{
          if (!isCurrent()) return;
          if (status.status==='error' && !status.count) { fail(status.message); return; }
          this.status.building = status.message;
          host.updateNotice();
        },
        onTerrainStatus:message=>{if(isCurrent()){this.status.terrain=message;host.updateNotice();}},
        onOsmTileError:()=>{if(isCurrent()){this.status.base='일부 도로 배경 타일을 불러오지 못했습니다.';host.updateNotice();}},
        onViewChange:view=>{if (isCurrent() && this.scene) this.copyView(view);},
        onClinicInspect:(rows,pinned)=>{
          if(!isCurrent() || !pinned || !rows.length) return;
          host.inspectSceneRows(rows);
        },
        onClinicStation:station=>{if(isCurrent())host.showStation(station);},
      });
      if (!isCurrent()) { created.destroy(); return; }
      this.scene = created;
      // Region or radius may have changed while MapLibre and its worker loaded.
      this.syncCamera();
      this.syncOverlay();
      host.updateMode();
    } catch (error) {
      fail(error?.message || '3D 지도를 열 수 없습니다.');
    } finally {
      clearTimeout(timer);
    }
  }

  copyView(view) {
    const {width,height} = this.host.dimensions();
    if (!width || !height) return;
    this.orientation = {bearing:view.bearing,pitch:view.pitch};
    const projected = this.engine.cameraToSvgView(view.center,view.zoom,width,height);
    if (projected) this.host.nav.mapView = projected;
  }

  close(message = '', redraw = true) {
    const scene = this.scene;
    this.request?.abort();
    this.request = null;
    this.scene = null;
    this.boundaryPath = null;
    if (scene) {
      if (redraw) this.copyView(scene.getView());
      scene.destroy();
    }
    this.message = message;
    this.status = {};
    if (redraw) {
      this.host.updateMode();
      this.host.showMap();
    }
  }

  syncCamera() {
    if (!this.scene || !this.host.nav.mapView) return;
    const {width,height} = this.host.dimensions();
    const next = this.engine.svgViewToCamera(this.host.nav.mapView,width,height);
    const current = this.scene.getView();
    if (Math.abs(current.zoom-next.zoom)>1e-6 || next.center.some((v,i)=>Math.abs(v-current.center[i])>1e-8)) {
      this.scene.setView(next);
    }
  }

  syncOverlay() {
    if (!this.scene) return;
    const host = this.host;
    const boundary = host.site?.boundary;
    if ((boundary?.path || null) !== (this.boundaryPath || null)) {
      const geometry = boundary && this.engine.svgPathToGeometry(boundary.path);
      this.scene.setView({regionFeatures:{type:'FeatureCollection',features:geometry ? [
        {type:'Feature',properties:{code:host.site.id,fill:'#70c3b1'},geometry}
      ] : []}});
      this.boundaryPath = boundary?.path || null;
    }
    this.scene.setRoute?.(host.fieldWalk || []);
    if (host.survey) {
      this.scene.setSurveyOverlay(host.survey.mapState);
      this.scene.setCommercialHighlight(host.survey.showShops);
    }
    const candidates=boundary ? [] : [{id:'◆',name:host.site.name,coordinate:host.site.coordinate}];
    if(host.streetStop)candidates.push({id:'상권',name:host.streetStop.name,coordinate:host.streetStop.coordinate});
    this.scene.setClinicOverlay({active:true,points:host.rows,transit:host.transit,candidates,
      catchment:host.catchment?.state,onCatchmentSelect:group=>host.inspectCatchment(group),
      activeCandidateId:'◆',radius:host.radius,selectedPoint:host.rows[host.selectedIndex]});
  }

  focusBuildings() {
    if (!this.scene) return;
    const view = this.scene.getView();
    const point = this.host.rows[this.host.selectedIndex]?.coordinate;
    const center = validCoordinate(point) ? point : view.center;
    const camera = buildingFocusCamera({...view,center},true);
    if (camera) this.scene.setView(camera);
  }
}

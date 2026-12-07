import * as maplibre from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {loadBuildingManifest,loadBuildingTile,visibleBuildingTiles} from '../building-data.js';
import {studyCamera} from './study-map-view.js';

const collection=features=>({type:'FeatureCollection',features});
const tileRoot=()=>new URL('../data/buildings/',document.baseURI).href;
const footprintCenters=new WeakMap();
function footprintCenter(feature) {
  if(!footprintCenters.has(feature)){
    const ring=feature.geometry.type==='MultiPolygon'?feature.geometry.coordinates[0][0]:feature.geometry.coordinates[0];
    const center=ring.reduce(([x,y],p)=>[x+p[0],y+p[1]],[0,0]);
    footprintCenters.set(feature,center.map(v=>v/ring.length));
  }
  return footprintCenters.get(feature);
}

export function createStudyScene(container,view,events) {
  maplibre.setWorkerUrl(workerUrl);
  const map=new maplibre.Map({
    container,...studyCamera(view),minZoom:12.8,maxZoom:19,attributionControl:false,
    cooperativeGestures:true,canvasContextAttributes:{antialias:true},renderWorldCopies:false,
    style:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#b7c8c2'}}]},
  });
  let revision=0,disposed=false,loaded=false,timer;
  const root=tileRoot();
  async function refreshBuildings() {
    const token=++revision;
    const source=map.getSource('study-buildings');
    if (!source) return;
    const bounds=map.getBounds();
    const west=bounds.getWest(),east=bounds.getEast(),south=bounds.getSouth(),north=bounds.getNorth();
    const pad=.0008;
    try {
      const manifest=await loadBuildingManifest(root);
      if(token!==revision || disposed) return;
      const tiles=visibleBuildingTiles(manifest,[west,south,east,north]);
      const result=await Promise.allSettled(tiles.map(tile=>loadBuildingTile(tile,{root})));
      if(token!==revision || disposed) return;
      const features=[];
      for(const batch of result) {
        if(batch.status!=='fulfilled') continue;
        for(const feature of batch.value){
          const [x,y]=footprintCenter(feature);
          if(x>=west-pad && x<=east+pad && y>=south-pad && y<=north+pad) features.push(feature);
        }
      }
      source.setData(collection(features));
      events.buildings(features.length,result.some(batch=>batch.status==='rejected'));
    } catch {
      if(token!==revision || disposed) return;
      source.setData(collection([]));events.buildings(0,true);
    }
  }
  function queueBuildings(){
    ++revision;clearTimeout(timer);timer=setTimeout(refreshBuildings,100);
  }
  map.on('style.load',()=>{
    if(disposed || loaded) return;
    map.addSource('street',{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19});
    map.addLayer({id:'street',source:'street',type:'raster',paint:{'raster-opacity':.88,'raster-saturation':-.52}});
    map.addSource('study-buildings',{type:'geojson',data:collection([])});
    map.addLayer({id:'extrusions',type:'fill-extrusion',source:'study-buildings',paint:{
      'fill-extrusion-color':['interpolate',['linear'],['get','height'],0,'#b1c7be',35,'#83a8a1',100,'#698d96'],
      'fill-extrusion-height':['get','height'],'fill-extrusion-base':['coalesce',['get','minHeight'],0],'fill-extrusion-opacity':.88,
    }});
    loaded=true;events.ready();queueBuildings();
  });
  map.on('error',event=>{if(event.sourceId==='street')events.roadsFailed();});
  map.on('move',()=>events.move());
  map.on('moveend',queueBuildings);
  const lost=event=>{event.preventDefault();events.failed();};
  map.getCanvas().addEventListener('webglcontextlost',lost);
  return {
    fit(next,coordinates){
      map.resize();const camera=studyCamera(next);
      map.stop();map.jumpTo(camera);
      // Perspective changes the lower edge. Check the actual projected pins after the tilt.
      for(let i=0;i<5 && map.getZoom()>map.getMinZoom();i++){
        const w=container.clientWidth,h=container.clientHeight;
        if(coordinates.every(p=>{const {x,y}=map.project(p);return x>=27 && x<=w-27 && y>=30 && y<=h-33;})) break;
        map.jumpTo({zoom:map.getZoom()-.2});
      }
      if(loaded)queueBuildings();
    },
    project:coordinate=>map.project(coordinate),
    zoomBy:delta=>map.easeTo({zoom:map.getZoom()+delta,duration:200}),
    remove(){disposed=true;++revision;clearTimeout(timer);map.getCanvas().removeEventListener('webglcontextlost',lost);map.remove();},
  };
}

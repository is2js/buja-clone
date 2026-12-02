import { clinicGroups, clinicRadiusRing } from './clinic-map.js';
import { metroFeatures, visibleMetroStations } from './clinic-metro-map.js';
import {createCatchmentSceneOverlay} from './clinic-catchment-overlay.js';
import {createOpeningBadge} from './clinic-marker-label.js';

const collection = features => ({type:'FeatureCollection',features});

function sameCandidatePins(previous = [], next = []) {
  return previous.length === next.length && previous.every((pin,i) => {
    const other = next[i];
    return pin.id === other.id && pin.name === other.name &&
      pin.coordinate?.[0] === other.coordinate?.[0] && pin.coordinate?.[1] === other.coordinate?.[1];
  });
}

export function createClinicSceneOverlay(map, Marker, {onInspect,onCandidate,onStation,onPick,isWalkPicking,onWalkPoint,beforeSelect,onFacilityPreview}) {
  let state = {}, markers = [], ringKey = '';
  const catchment=createCatchmentSceneOverlay(map,Marker,{
    onSelect:group=>state.onCatchmentSelect?.(group),clearHover:onFacilityPreview,
    isPicking:()=>Boolean(state.picking || isWalkPicking?.()),onPick:point=>isWalkPicking?.()?onWalkPoint?.(point):onPick?.(point)
  });
  function clearMarkers() {
    for (const marker of markers) marker.remove();
    markers = [];
  }
  function marker(point, style, symbol, label, activate, inspect, active = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'clinic-scene-symbol clinic-' + style + (active ? ' is-selected' : '');
    button.setAttribute('aria-label',label); button.title = label;
    const glyph = document.createElement('span');
    glyph.textContent = symbol;
    button.appendChild(glyph);
    const preview = () => {
      if (!inspect || state.picking || isWalkPicking?.()) return;
      onFacilityPreview?.();
      inspect();
    };
    button.addEventListener('pointerenter', e=>{ if(e.pointerType==='mouse' || e.pointerType==='pen') preview(); });
    button.addEventListener('focus', preview);
    button.addEventListener('pointerleave', ()=>onInspect?.([],false));
    button.addEventListener('blur', ()=>onInspect?.([],false));
    button.addEventListener('pointerdown', e=>e.stopPropagation());
    button.addEventListener('click', e=>{
      e.stopPropagation(); beforeSelect?.();
      if (isWalkPicking?.()) onWalkPoint?.(point);
      else if (state.picking) onPick?.(point);
      else activate();
    });
    markers.push(new Marker({element:button,anchor:style==='candidate' ? 'bottom' : 'center'}).setLngLat(point).addTo(map));
    return button;
  }
  function rebuild() {
    clearMarkers();
    if (!state.active) return;
    const container = map.getContainer();
    const bounds = map.getBounds();
    const groups = clinicGroups(state.points,{width:container.clientWidth,height:container.clientHeight,
      bounds:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()], near:map.getZoom() >= 16, selectedPoint:state.selectedPoint, project:p=>map.project(p)});
    const stations=visibleMetroStations(state.transit?.stations,{width:container.clientWidth,height:container.clientHeight,project:p=>map.project(p)});
    for (const s of stations) {
      const button=marker(s.station.coordinate,'metro-dot',s.transfer?'●':'',s.label,()=>onStation?.(s.station),null);
      button.style.setProperty('--metro-color',s.color);
      if (s.showLabel) {
        const name=document.createElement('span');
        name.className='clinic-scene-metro-name' + (s.flip?' align-left':'');
        name.textContent=s.name;
        button.appendChild(name);
      }
    }
    for (const group of groups) {
      const button = marker(group.coordinate,group.style,group.symbol,group.label,()=>{
        if (group.zoomable) {
          onInspect?.([],true);
          map.easeTo({center:group.coordinate,zoom:Math.min(18,map.getZoom()+2),duration:200});
        } else onInspect?.(group.rows,true);
      },()=>{ if (!group.zoomable) onInspect?.(group.rows,false); },group.rows.includes(state.selectedPoint));
      button.setAttribute('data-clinic-preview',group.preview);
      if (group.status.recent) button.className+=' has-recent-opening';
      if (group.status.closed) button.className+=' is-closed';
      if (group.status.mixed) button.className+=' has-closure';
      button.clinicPreviewLines=group.previewLines;
      if (group.newOpening) {
        const badge=createOpeningBadge(group.previewLines[0].permit);
        badge.setAttribute('aria-hidden','true');
        button.appendChild(badge);
      }
      // MapLibre also listens on the canvas container that holds these buttons.
      // Only the top marker owns hover; keep drag movement available to the map.
      button.addEventListener('mousemove',event=>{ if (!event.buttons) event.stopPropagation(); });
      if (group.rows.length > 1) {
        button.title = group.label+'\n'+group.preview;
        button.setAttribute('aria-label',button.title);
      }
    }
    for (const c of state.candidates || []) if (Array.isArray(c.coordinate) && c.coordinate.length === 2 && c.coordinate.every(Number.isFinite)) {
      marker(c.coordinate,'candidate',c.id,'후보 '+c.id+' · '+c.name,()=>onCandidate?.(c.id),null,c.id===state.activeCandidateId);
    }
  }
  function setRadius() {
    const selected = state.active && state.candidates?.find(c=>c.id===state.activeCandidateId);
    const key = selected ? selected.coordinate + '|' + state.radius : '';
    if (key === ringKey) return;
    ringKey = key;
    const ring = selected ? clinicRadiusRing(selected.coordinate,state.radius) : [];
    const geo = collection(ring.length ? [{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring]}}] : []);
    const source = map.getSource('clinic-radius');
    if (source) { source.setData(geo); return; }
    if (!ring.length) return;
    map.addSource('clinic-radius',{type:'geojson',data:geo});
    map.addLayer({id:'clinic-radius-fill',type:'fill',source:'clinic-radius',paint:{'fill-color':'#d99028','fill-opacity':.13}},'gtx-lines');
    map.addLayer({id:'clinic-radius-line',type:'line',source:'clinic-radius',paint:{'line-color':'#a65b08','line-width':2,'line-dasharray':[3,2]}},'gtx-lines');
  }
  function setMetroLines(segments) {
    const geo=metroFeatures(segments), id='clinic-metro-lines';
    const source=map.getSource(id);
    if (source) { source.setData(geo); return; }
    if (!geo.features.length) return;
    map.addSource(id,{type:'geojson',data:geo});
    map.addLayer({id,type:'line',source:id,layout:{'line-cap':'round','line-join':'round'},
      paint:{'line-color':['get','color'],'line-width':3,'line-opacity':.85}},'gtx-lines');
  }
  const clearHover = ()=>{ if (state.active) onInspect?.([],false); };
  map.on('moveend',rebuild);
  map.on('movestart',clearHover);
  return {
    get active() {return Boolean(state.active);},
    get picking() {return Boolean(state.active && state.picking);},
    setState(next) {
      const metroChanged=state.transit?.segments!==next?.transit?.segments || state.active!==next?.active;
      const changed = state.active !== next?.active || state.points !== next?.points || !sameCandidatePins(state.candidates,next?.candidates) || state.transit?.stations!==next?.transit?.stations ||
        state.activeCandidateId !== next?.activeCandidateId || state.selectedPoint !== next?.selectedPoint || state.radius !== next?.radius;
      state = next || {};
      catchment.update(state.active ? state.catchment : null);
      if (metroChanged) setMetroLines(state.active ? state.transit?.segments : null);
      if (changed) {setRadius();rebuild();}
    },
    destroy() {map.off('moveend',rebuild);map.off('movestart',clearHover);clearMarkers();catchment.destroy();},
  };
}

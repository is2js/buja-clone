import { clinicGroups, clinicRadiusRing } from './clinic-map.js';

const collection = features => ({type:'FeatureCollection',features});

export function createClinicSceneOverlay(map, Marker, {onInspect,onCandidate,onPick,isWalkPicking,onWalkPoint,beforeSelect}) {
  let state = {}, markers = [], ringKey = '';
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
    const preview = () => { if (!state.picking && !isWalkPicking?.()) inspect?.(); };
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
  }
  function rebuild() {
    clearMarkers();
    if (!state.active) return;
    const container = map.getContainer();
    const bounds = map.getBounds();
    const groups = clinicGroups(state.points,{width:container.clientWidth,height:container.clientHeight,
      bounds:[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()], near:map.getZoom() >= 16, project:p=>map.project(p)});
    for (const group of groups) {
      marker(group.coordinate,group.style,group.symbol,group.label,()=>{
        if (group.zoomable) map.easeTo({center:group.coordinate,zoom:Math.min(18,map.getZoom()+2),duration:200});
        else onInspect?.(group.rows,true);
      },()=>{ if (!group.zoomable) onInspect?.(group.rows,false); });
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
  const clearHover = ()=>{ if (state.active) onInspect?.([],false); };
  map.on('moveend',rebuild);
  map.on('movestart',clearHover);
  return {
    get active() {return Boolean(state.active);},
    get picking() {return Boolean(state.active && state.picking);},
    setState(next) {
      const changed = state.active !== next?.active || state.points !== next?.points || state.candidates !== next?.candidates ||
        state.activeCandidateId !== next?.activeCandidateId || state.radius !== next?.radius;
      state = next || {};
      if (changed) {setRadius();rebuild();}
    },
    destroy() {map.off('moveend',rebuild);map.off('movestart',clearHover);clearMarkers();},
  };
}

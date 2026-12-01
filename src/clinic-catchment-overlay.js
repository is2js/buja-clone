import {clinicRadiusRing} from './clinic-map.js';

const number = new Intl.NumberFormat('ko-KR');
const violet = '#7140ae';
const glyph = '<path class="catchment-house" d="M-9 -1 0 -9 9 -1V8H3V2H-2V8H-9Z"/>';
const escape = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Coincident representative points share one pin. Each contributing complex
// stays individually identifiable, with its own household count.
export function catchmentGroups(state) {
  const groups = new Map();
  for (const row of state?.result?.complexes || []) {
    const key = row.coordinate.join(',');
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

export function catchmentGroupLabel(group) {
  return group.map(row=>{
    const size = Number.isFinite(row.households) ? number.format(row.households)+'세대' : '세대수 미확인';
    return row.name+' · '+size+' · 직선 '+number.format(Math.round(row.distanceM))+'m'+
      (row.sourceKey==='gg' ? ' · 같은 필지 내 놀이시설 기준점' : '');
  }).join('\n');
}

export function catchmentSvg(state,view,projection) {
  if (!state || !view?.pixelWidth) return '';
  const ring = clinicRadiusRing(state.center,state.radiusM);
  if (!ring.length) return '';
  const project = point=>projection.toXY(...point).join(',');
  const unit = view.w/view.pixelWidth;
  const polygon = '<polygon class="catchment-ring" pointer-events="none" points="'+ring.map(project).join(' ')+'"/>';
  const pins = catchmentGroups(state).map((group,index)=>{
    const label = escape(catchmentGroupLabel(group));
    return '<g role="button" tabindex="0" class="catchment-pin" data-catchment-pin="'+index+'" data-clinic-preview="'+label+'" aria-label="'+label+'" transform="translate('+project(group[0].coordinate)+') scale('+unit+')"><title>'+label+'</title><circle r="12" fill="transparent"/>'+glyph+'</g>';
  });
  return polygon+pins.join('');
}

const sourceId = 'clinic-apartment-catchment';
export function createCatchmentSceneOverlay(map,Marker,{onSelect,clearHover,isPicking,onPick}={}) {
  let markers = [], previousResult, previousRing = '';
  function clearPins() {
    for (const marker of markers) marker.remove();
    markers = [];
  }
  function setRing(state) {
    const key = state?.center ? state.center.join(',')+'|'+state.radiusM : '';
    if (key===previousRing) return;
    previousRing=key;
    const ring = key ? clinicRadiusRing(state.center,state.radiusM) : [];
    const data = {type:'FeatureCollection',features:ring.length ? [
      {type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring]}}
    ] : []};
    const source = map.getSource(sourceId);
    if (source) {source.setData(data);return;}
    if (!ring.length) return;
    map.addSource(sourceId,{type:'geojson',data});
    map.addLayer({id:sourceId+'-fill',type:'fill',source:sourceId,paint:{'fill-color':violet,'fill-opacity':.10}},'gtx-lines');
    map.addLayer({id:sourceId+'-line',type:'line',source:sourceId,paint:{'line-color':violet,'line-width':2,'line-dasharray':[4,2]}},'gtx-lines');
  }
  return {
    update(state) {
      setRing(state);
      if (previousResult===state?.result) return;
      previousResult=state?.result;
      clearPins();
      for (const group of catchmentGroups(state)) {
        const point=group[0].coordinate, label=catchmentGroupLabel(group);
        const button=document.createElement('button');
        button.type='button';
        button.className='catchment-pin catchment-scene-pin';
        button.title=label;
        button.setAttribute('aria-label',label);
        button.setAttribute('data-clinic-preview',label);
        button.innerHTML='<svg aria-hidden="true" viewBox="-12 -12 24 24">'+glyph+'</svg>';
        if (clearHover) for (const event of ['focus','pointerenter']) button.addEventListener(event,clearHover);
        button.addEventListener('mousemove',e=>{if(!e.buttons)e.stopPropagation();});
        button.addEventListener('pointerdown',e=>e.stopPropagation());
        button.addEventListener('click',e=>{
          e.stopPropagation();
          if (isPicking?.()) onPick?.(point);
          else onSelect?.(group);
        });
        markers.push(new Marker({element:button}).setLngLat(point).addTo(map));
      }
    },
    destroy(){clearPins();setRing(null);},
  };
}

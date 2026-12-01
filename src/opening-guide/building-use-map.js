import {mapProjection} from '../map.js';
import {fitOpeningMap,openingMapRadius} from './linked-map-view.js';
import {loadBuildingUses,useLabels} from './building-uses.js';
import {visibleShopPins} from './linked-map-survey.js';

const ns='http://www.w3.org/2000/svg';
function svg(type,attrs) {
  const el=document.createElementNS(ns,type);
  for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
  return el;
}
function pin(row,selected,scene) {
  const el=scene?document.createElement('button'):svg('g',{role:'button',tabindex:0});
  if(scene)el.type='button';
  el.dataset.usePin=row.id;
  el.setAttribute('class','olmap-use-pin use-'+row.status+(selected?' is-current':''));
  el.dataset.clinicPreview=useLabels[row.status]+' · '+row.name;
  el.setAttribute('aria-label',el.dataset.clinicPreview);
  el.setAttribute('aria-pressed',String(selected));
  const icon=svg('svg',{x:-13,y:-13,width:26,height:26,viewBox:'-13 -13 26 26','aria-hidden':'true'});
  icon.append(svg('rect',{x:-13,y:-13,width:26,height:26,fill:'transparent'}));
  icon.append(svg('rect',{class:'use-pin-box',x:-8,y:-8,width:16,height:16,rx:3}));
  const label=svg('text',{x:0,y:3.6,'text-anchor':'middle'});
  label.textContent=row.status==='first'?'1':'복';
  icon.append(label);el.append(icon);
  return el;
}

export class BuildingUseMap {
  constructor(host) {this.host=host;this.enabled=true;this.reset();}
  reset() {
    this.context=null;this.data=null;this.failed=false;this.selected=null;this.pending=null;
    this.panel();
    this.renderScene?.();
  }
  async ensure() {
    const host=this.host;
    if(!this.enabled || !host.site || this.failed || this.data)return;
    if(this.context)return this.context;
    const request=loadBuildingUses(host.site,host.radius).then(data=>{
      if(this.context===request)this.data=data;
    }).catch(()=>{if(this.context===request)this.failed=true;}).finally(()=>{
      if(this.context===request){this.context=null;this.refresh();}
    });
    this.context=request;
    return request;
  }
  refresh(){
    this.panel();
    const host=this.host;
    if(host.mode3d?.active)this.renderScene?.();
    else if(host.isConnected && host.active && host.nav.mapView)this.draw(host.nav.mapView);
  }
  toggle(){
    this.enabled=!this.enabled;
    this.pending=null;
    if(this.enabled){this.failed=false;this.ensure();}
    else this.clear();
    this.host.hideMarkerPreview();
    this.refresh();
  }
  notify(id){
    this.host.dispatchEvent(new CustomEvent('guide-building-use',{bubbles:true,detail:{id,siteId:this.host.site?.id,radius:this.host.radius}}));
  }
  clear(){
    this.pending=null;
    if(!this.selected)return;
    this.selected=null;this.notify(null);this.refresh();
  }
  async focus(id){
    const request=Symbol();
    this.pending=request;
    this.enabled=true;this.failed=false;
    this.host.scrollIntoView({block:'center'});
    await this.ensure();
    if(this.pending!==request)return;
    const row=this.data?.items.find(r=>r.id===id);
    if(row)this.select(row,true);
  }
  select(row,fromDirectory=false){
    const host=this.host;
    if(host.survey.picking && !fromDirectory){host.survey.pick(row.coordinate);return;}
    if(host.survey.picking)host.survey.togglePick();
    host.hideMarkerPreview();
    host.brokers?.dismiss();
    this.pending=null;this.selected=row;
    if(fromDirectory){
      const v=host.nav.mapView;
      const detail=fitOpeningMap(openingMapRadius(row.coordinate,150),host.dimensions());
      if(detail){
        const w=v?Math.min(v.w,detail.w):detail.w,[x,y]=mapProjection.toXY(...row.coordinate);
        host.nav.mapView={...detail,w,x:x-w/2,y:y-w*detail.ratio/2};
        if(host.mode3d.active)host.mode3d.syncCamera();else if(host.active)host.draw();
      }
    }
    this.notify(row.id);
    this.refresh();
  }
  panel(){
    const host=this.host, button=host.querySelector('[data-use-switch]');
    if(!button)return;
    button.setAttribute('aria-pressed',String(this.enabled));
    const status=host.querySelector('[data-use-status]');
    status.textContent=!this.enabled?'':this.failed?'건물 용도 자료를 불러오지 못했습니다.':this.data?
      '주소가 연결된 제1종·복합 건물 '+this.data.items.length.toLocaleString('ko-KR')+'곳 · 확대하면 더 많은 주소가 표시됩니다.':'건물 용도 확인 중';
    host.querySelector('[data-use-retry]').hidden=!this.enabled || !this.failed;
    const panel=host.querySelector('[data-use-detail]'), row=this.selected;
    panel.hidden=!row;
    if(row){
      panel.classList.toggle('use-mixed',row.status==='mixed');
      panel.querySelector('strong').textContent=row.name+' · '+useLabels[row.status];
      panel.querySelector('[data-use-address]').textContent=row.address+' · '+Math.round(row.meters)+'m';
      panel.querySelector('[data-use-record]').textContent='국토부 표제부 '+this.data.asOf+' · 주용도 '+row.mainUse+
        (row.status==='mixed'?' · 기타용도에 제1종 근린생활시설 기재':'')+' · 소진공 주소점 '+this.data.coordinateDate;
    }
  }
  draw(view){
    const layer=this.host.querySelector('[data-use-pins]'), priority=this.host.querySelector('[data-use-priority]');
    if(!layer || !priority)return;
    layer.replaceChildren();priority.replaceChildren();
    if(!this.enabled || !this.data)return;
    const unit=view.w/view.pixelWidth;
    const visible=visibleShopPins(this.data.items,p=>{
      const [x,y]=mapProjection.toXY(...p);return {x:(x-view.x)/unit,y:(y-view.y)/unit};
    },view.pixelWidth,view.pixelWidth*view.ratio,this.selected?.id);
    for(const row of visible){
      const selected=row.id===this.selected?.id, el=pin(row,selected,false);
      el.setAttribute('transform','translate('+mapProjection.toXY(...row.coordinate).join(' ')+') scale('+unit+')');
      (selected?priority:layer).append(el);
    }
  }
  attachScene(map,Marker,clearHover){
    let markers=[];
    const clear=()=>{for(const marker of markers)marker.remove();markers=[];};
    const render=()=>{
      if(this.host.previewMarker?.dataset.usePin)this.host.hideMarkerPreview();
      clear();
      if(!this.enabled || !this.data)return;
      const box=map.getContainer();
      for(const row of visibleShopPins(this.data.items,p=>map.project(p),box.clientWidth,box.clientHeight,this.selected?.id)){
        const button=pin(row,row.id===this.selected?.id,true);
        button.addEventListener('pointerenter',clearHover);button.addEventListener('focus',clearHover);
        button.addEventListener('pointerdown',e=>e.stopPropagation());
        button.addEventListener('mousemove',e=>{if(!e.buttons)e.stopPropagation();});
        button.addEventListener('click',e=>{e.stopPropagation();this.select(row);});
        markers.push(new Marker({element:button}).setLngLat(row.coordinate).addTo(map));
      }
    };
    this.renderScene=render;
    map.on('moveend',render);render();
    return ()=>{map.off('moveend',render);clear();if(this.renderScene===render)this.renderScene=null;};
  }
}

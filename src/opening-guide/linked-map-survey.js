import {distanceMeters} from '../walking.js';
import {validCoordinate} from '../clinic-notebook.js';
import {mapProjection} from '../map.js';
import {loadShopAreas} from './shop-areas.js';

const ns='http://www.w3.org/2000/svg';
const number=new Intl.NumberFormat('ko-KR');
const roomLabels={unverified:'용도 미확인',ledger:'대장 열람 기록',verifiedFirst:'내 대장 확인 · 제1종 호실',review:'변경·추가 확인'};
const roomSigns={unverified:'?',ledger:'✓',verifiedFirst:'1',review:'!'};
const svg=(name,attrs={})=>{
  const el=document.createElementNS(ns,name);
  for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  return el;
};

// Work in screen pixels so a tilted camera and the flat map have the same density.
// Input areas are ordered by shop count. Zooming reveals areas hidden by neighbours.
export function visibleShopPins(areas,project,width,height,selected) {
  const visible=[];
  const occupied=[];
  const priority=areas.find(a=>a.id===selected);
  for (const area of priority ? [priority,...areas.filter(a=>a!==priority)] : areas) {
    const {x,y}=project(area.coordinate);
    if (!(x>=0 && x<=width && y>=0 && y<=height)) continue;
    if (occupied.some(p=>Math.abs(x-p.x)<36 && Math.abs(y-p.y)<32)) continue;
    visible.push(area);
    occupied.push({x,y});
  }
  return visible;
}

export function roomsInRadius(rooms,center,radius) {
  if (!validCoordinate(center)) return [];
  return rooms.filter(r=>validCoordinate(r.coordinate) && distanceMeters(r.coordinate,center)<=radius);
}

export function groupRoomPins(rooms) {
  const groups=new Map();
  for (const room of rooms) {
    const key=room.coordinate.join(',');
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(room);
  }
  return [...groups.values()].map(rows=>rows.length===1 ? rows[0] :
    {id:rows[0].id,coordinate:rows[0].coordinate,members:rows,status:'multiple',label:'후보 호실 '+rows.length+'개'});
}

function pinGlyph(roomStatus) {
  const el=svg('svg',{viewBox:'-12 -12 24 24',x:-12,y:-12,width:24,height:24,'aria-hidden':'true'});
  if (roomStatus) {
    el.append(svg('path',{class:'survey-room-shape',d:'M0 -11 10 -4 8 7 0 11 -8 7 -10 -4Z'}));
    const sign=svg('text',{x:0,y:3.5,'text-anchor':'middle'});
    sign.textContent=roomStatus==='multiple'?'≡':roomSigns[roomStatus];
    el.append(sign);
  } else {
    el.append(svg('rect',{class:'survey-shop-shape',x:-10,y:-10,width:20,height:20,rx:5}));
    el.append(svg('path',{class:'survey-shop-door',d:'M-6 -1 -4 -6H4L6 -1ZM-4 0V5H4V0M0 5V1'}));
  }
  return el;
}

function marker(item,room,context,inScene) {
  let status=null;
  if(room){
    status=Object.hasOwn(roomLabels,item.status)?item.status:'unverified';
    if(item.status==='ledger' && item.firstClassVerified)status='verifiedFirst';
    if(item.members)status='multiple';
  }
  const label=room ? (item.label || '후보 호실')+' · '+(item.members?'호실 선택':roomLabels[status]) : '상가 업소 '+number.format(item.count)+'곳';
  const info=room ? label : label+' · 기준점에서 직선 '+number.format(Math.round(distanceMeters(context.center,item.coordinate)))+'m';
  const tag=inScene ? document.createElement('button') : svg('g',{role:'button',tabindex:0});
  if(inScene) tag.type='button';
  tag.setAttribute('class','olmap-survey-pin '+(room?'room-'+status:'shop-pin')+(item.id===context.selected && !room?' is-current':''));
  tag.setAttribute(room?'data-room-pin':'data-shop-pin',item.id);
  tag.setAttribute('data-clinic-preview',info);
  tag.setAttribute('aria-label',info);
  if (!inScene) tag.append(svg('rect',{x:-14,y:-14,width:28,height:28,fill:'transparent'}));
  tag.append(pinGlyph(status));
  return tag;
}

export function drawSurveySvg(layer,context,view) {
  const unit=view.w/view.pixelWidth;
  const project=point=>{
    const [x,y]=mapProjection.toXY(...point);
    return {x:(x-view.x)/unit,y:(y-view.y)/unit};
  };
  const pins=visibleShopPins(context.areas,project,view.pixelWidth,view.pixelWidth*view.ratio,context.selected);
  const add=(item,room)=>{
    const el=marker(item,room,context,false);
    el.setAttribute('transform','translate('+mapProjection.toXY(...item.coordinate).join(' ')+') scale('+unit+')');
    return el;
  };
  layer.shops.replaceChildren(...pins.map(a=>add(a,false)));
  layer.rooms.replaceChildren(...context.rooms.map(r=>add(r,true)));
}

export function createSurveySceneMarkers(map,Marker,clearHover,onSelect) {
  let state,markers=[];
  const clear=()=>{for (const m of markers) m.remove();markers=[];};
  const render=()=>{
    clear();
    if (!state) return;
    const box=map.getContainer();
    const shopPins=visibleShopPins(state.areas,p=>map.project(p),box.clientWidth,box.clientHeight,state.selected);
    const add=(item,room)=>{
      const el=marker(item,room,state,true);
      el.addEventListener('pointerenter',clearHover);
      el.addEventListener('focus',clearHover);
      el.addEventListener('mousemove',e=>{if(!e.buttons)e.stopPropagation();});
      el.addEventListener('pointerdown',e=>e.stopPropagation());
      el.addEventListener('click',e=>{e.stopPropagation();onSelect(item,room);});
      markers.push(new Marker({element:el}).setLngLat(item.coordinate).addTo(map));
    };
    for (const item of shopPins) add(item,false);
    for (const room of state.rooms) add(room,true);
  };
  map.on('moveend',render);
  return {
    update(next){state=next;render();},
    destroy(){map.off('moveend',render);clear();},
  };
}

export class SurveyMapState {
  constructor(host,load=loadShopAreas) {
    this.host=host;
    this.load=load;
    this.rooms=[];
    this.showShops=true;
    this.revision=0;
    this.reset();
  }

  reset() {
    this.revision++;
    this.data=null;
    this.state='idle';
    this.selected=null;
    this.roomChoiceIds=[];
    this.focusId=null;
    this.picking=false;
    this.hint='';
  }

  async ensureShops() {
    const {host}=this;
    if (!this.showShops || !host.site?.id || !host.active || this.state!=='idle') return;
    const revision=++this.revision;
    this.state='loading';
    this.controls();
    try {
      const data=await this.load(host.site.id,host.radius);
      if (revision!==this.revision) return;
      this.data=data;
      this.state='ready';
    } catch {
      if (revision!==this.revision) return;
      this.state='error';
    }
    this.refresh();
    if(this.host.active)this.host.applyShopFocus();
  }

  get mapState() {
    return {areas:this.showShops ? this.data?.areas || [] : [],rooms:groupRoomPins(roomsInRadius(this.rooms,this.host.site?.coordinate,this.host.radius)),
      center:this.host.site?.coordinate,selected:this.selected?.id};
  }

  toggleShops() {
    this.showShops=!this.showShops;
    this.focusId=null;
    this.selected=null;
    this.ensureShops();
    this.refresh();
  }

  togglePick() {
    this.picking=!this.picking;
    this.hint='';
    this.host.hideMarkerPreview();
    this.controls();
  }

  pick(point) {
    if (!this.picking || !validCoordinate(point)) return;
    if (distanceMeters(point,this.host.site.coordinate)>this.host.radius) {
      this.hint='선택한 반경 안의 건물이나 출입구를 눌러 주세요.';
      this.controls();return;
    }
    this.togglePick();
    this.host.dispatchEvent(new CustomEvent('guide-room-picked',{bubbles:true,detail:{coordinate:point}}));
  }

  inspect(item,room) {
    if (this.picking) {this.pick(item.coordinate);return;}
    this.host.hideMarkerPreview();
    this.roomChoiceIds=[];
    if (room) {
      this.selected=null;
      if (item.members) {
        this.host.stationLabel='';this.host.groupIndexes=[];
        this.roomChoiceIds=item.members.map(r=>r.id);
      } else this.host.dispatchEvent(new CustomEvent('guide-room-open',{bubbles:true,detail:{id:item.id}}));
    } else {
      this.selected=item;
      this.host.stationLabel='';
      this.host.groupIndexes=[];
    }
    this.refresh();
  }

  selectedDescription() {
    const area=this.selected;
    if (!area) return '';
    const distance=Math.round(distanceMeters(area.coordinate,this.host.site.coordinate));
    const mix=area.mix.map(m=>m.name+' '+number.format(m.count)+'곳').join(' · ');
    return '상가 업소 '+number.format(area.count)+'곳 · 기준점에서 직선 '+number.format(distance)+'m\n'+mix;
  }

  controls() {
    const host=this.host;
    if (!host.surface || !host.isConnected) return;
    host.classList.toggle('olmap-picking-room',this.picking);
    host.querySelector('[data-shop-switch]').setAttribute('aria-pressed',String(this.showShops));
    host.querySelector('[data-shop-legend]').hidden=!this.showShops;
    host.querySelector('[data-room-first-key]').hidden=!roomsInRadius(this.rooms,host.site?.coordinate,host.radius).some(room=>room.firstClassVerified);
    const button=host.querySelector('[data-room-pick]');
    button.setAttribute('aria-pressed',String(this.picking));
    button.textContent=this.picking?'위치 선택 취소':'후보 호실 찍기';
    host.querySelector('[data-room-at-center]').hidden=!this.picking;
    host.querySelector('[data-shop-retry]').hidden=!this.showShops || this.state!=='error';
    let status='';
    if(this.showShops) {
      if(this.state==='loading') status='업소 분포를 불러오는 중입니다.';
      if(this.state==='error') status='상가 업소 분포를 불러오지 못했습니다.';
      if(this.state==='ready') status='소상공인시장진흥공단 '+this.data.asOf+' · 반경 내 업소 '+number.format(this.data.total)+'곳';
    }
    host.querySelector('[data-shop-status]').textContent=status;
    host.querySelector('[data-room-instruction]').textContent=this.picking ? this.hint || '지도에서 건물 위치를 누르세요. 3D에서도 지상 대표점을 기록합니다.' : '';
  }

  refresh() {
    this.controls();
    const host=this.host;
    if(!host.active || !host.isConnected || !host.nav.mapView) return;
    host.hideMarkerPreview();
    if(host.mode3d.active) {
      host.mode3d.scene?.setSurveyOverlay(this.mapState);
      host.mode3d.scene?.setCommercialHighlight(this.showShops);
    }
    else host.drawSurvey();
    host.updateDetails();
  }
}

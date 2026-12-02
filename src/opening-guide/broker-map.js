import {mapProjection} from '../map.js';
import {validCoordinate} from '../clinic-notebook.js';
import {revealOpeningPlace} from './linked-map-view.js';
import {loadBrokers} from './brokers.js';

const ns='http://www.w3.org/2000/svg';
const number=new Intl.NumberFormat('ko-KR');

// A selected office keeps its own marker at its registered position, even in a cluster.
export function brokerGroups(rows,project,width,height,selectedId) {
  const cells=new Map();
  for (const row of rows) {
    if (!validCoordinate(row.coordinate)) continue;
    const {x,y}=project(row.coordinate);
    if (!(x>=0 && x<=width && y>=0 && y<=height)) continue;
    const key=row.id===selectedId ? 'selected' : [Math.floor(x/52),Math.floor(y/48)].join(',');
    if (!cells.has(key)) cells.set(key,[]);
    cells.get(key).push(row);
  }
  const groups=[];
  for (const members of cells.values()) {
    const sum=members.reduce(([lon,lat],r)=>[lon+r.coordinate[0],lat+r.coordinate[1]],[0,0]);
    groups.push({rows:members,coordinate:sum.map(n=>n/members.length),selected:members[0].id===selectedId});
  }
  return groups.sort((a,b)=>Number(a.selected)-Number(b.selected));
}

function svg(tag,attrs={}) {
  const node=document.createElementNS(ns,tag);
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  return node;
}

function pin(group,index,inScene) {
  const row=group.rows[0], n=group.rows.length;
  const tag=inScene ? document.createElement('button') : svg('g',{role:'button',tabindex:0});
  if(inScene)tag.type='button';
  tag.dataset.brokerPin=String(index);
  const caption=n===1 ? row.name+' · '+(row.phone || '공개 전화번호 없음') : '주변 중개사무소 '+n+'곳 · 눌러서 연락처 보기';
  tag.setAttribute('class','olmap-broker-pin'+(group.selected?' is-current':''));
  tag.setAttribute('aria-label',caption);
  tag.setAttribute('aria-pressed',String(group.selected));
  tag.dataset.clinicPreview=caption;
  const glyph=svg('svg',{x:-15,y:-15,width:30,height:30,viewBox:'-15 -15 30 30','aria-hidden':'true'});
  glyph.append(svg('rect',{x:-15,y:-15,width:30,height:30,fill:'transparent'}));
  glyph.append(svg('path',{class:'broker-sign',d:'M-10 -9H10Q12 -9 12 -7V5Q12 7 10 7H3L0 11L-3 7H-10Q-12 7 -12 5V-7Q-12 -9 -10 -9Z'}));
  const text=svg('text',{x:0,y:2.8,'text-anchor':'middle'});
  text.textContent=n===1 ? '부' : (n>99?'99+':String(n));
  glyph.append(text);
  tag.append(glyph);
  return tag;
}

export class BrokerMapLayer {
  constructor(host,load=loadBrokers) {
    this.host=host;
    this.load=load;
    this.enabled=true;
    this.reset();
  }

  reset() {
    this.request=null;
    this.focusRequest=null;
    this.rows=[];
    this.groups=[];
    this.ready=false;
    this.failed=false;
    this.clearSelection();
    this.updateControls();
    this.drawScene?.();
  }

  ensure() {
    if(!this.enabled || !this.host.site?.id || this.ready || this.failed)return;
    if(this.request)return this.request;
    const siteId=this.host.site.id, radius=this.host.radius;
    const request=Promise.resolve().then(()=>this.load(siteId,radius)).then(rows=>{
      if(this.request!==request)return;
      this.rows=rows;
      this.ready=true;
    }).catch(()=>{
      if(this.request!==request)return;
      this.failed=true;
    }).finally(()=>{
      if(this.request===request){
        this.request=null;
        this.refresh();
      }
    });
    this.request=request;
    this.updateControls();
    return request;
  }

  updateControls(){
    const button=this.host.querySelector('[data-broker-switch]');
    if(!button)return;
    button.setAttribute('aria-pressed',String(this.enabled));
    this.host.querySelector('[data-broker-retry]').hidden=!this.failed || !this.enabled;
    const status=this.host.querySelector('[data-broker-status]');
    status.textContent=!this.enabled ? '' : this.failed ? '중개사무소 자료를 불러오지 못했습니다.' :
      this.ready ? (this.rows.length ? '중개사무소 '+number.format(this.rows.length)+'곳 · 부 표식이나 숫자를 눌러 연락처 보기' : '이 반경에 연결된 중개사무소 자료 없음') :
      this.request ? '중개사무소 확인 중' : '';
  }

  refresh(){
    this.updateControls();
    if(!this.host.isConnected)return;
    if(this.host.mode3d.active)this.drawScene?.();
    else if(this.host.active && this.host.nav.mapView)this.draw(this.host.nav.mapView);
  }

  emit(id){
    this.host.dispatchEvent(new CustomEvent('guide-broker',{bubbles:true,detail:{id,siteId:this.host.site?.id,radius:this.host.radius}}));
  }

  clearSelection() {
    this.focusRequest=null;
    const hadSelection=this.selected!=null;
    this.selected=null;
    this.choices=[];
    const panel=this.host.querySelector('[data-broker-contact]');
    if(panel){ panel.hidden=true; panel.querySelector('[data-broker-body]').replaceChildren(); }
    if(hadSelection)this.emit(null);
  }

  dismiss(returnFocus=false){
    this.focusRequest=null;
    if(!this.selected && !this.choices.length)return;
    const hadFocus=returnFocus && this.host.querySelector('[data-broker-contact]')?.contains(document.activeElement);
    this.clearSelection();
    this.refresh();
    if(hadFocus)this.host.querySelector('[data-broker-switch]')?.focus({preventScroll:true});
  }

  toggle(){
    this.enabled=!this.enabled;
    if(this.enabled)this.ensure();else this.clearSelection();
    this.host.hideMarkerPreview?.();
    this.refresh();
  }

  retry(){
    this.failed=false;
    this.ensure();
  }

  async focus(id){
    this.host.uses?.clear();
    const siteId=this.host.site?.id,radius=this.host.radius,request=Symbol();
    this.focusRequest=request;
    this.enabled=true;
    this.failed=false;
    (this.host.frame || this.host).scrollIntoView({block:'center'});
    this.updateControls();
    await this.ensure();
    if(this.focusRequest!==request || !this.enabled || siteId!==this.host.site?.id || radius!==this.host.radius)return;
    const row=this.rows.find(row=>row.id===id);
    if(row)this.choose([row],true);
  }

  choose(rows,focus=false){
    if(!rows.length)return;
    this.focusRequest=null;
    const host=this.host;
    if(host.survey?.picking && !focus){host.survey.pick(rows[0].coordinate);return;}
    if(host.survey?.picking) host.survey.togglePick();
    host.hideMarkerPreview?.();
    this.choices=rows;
    this.selected=rows.length===1 ? rows[0] : null;
    if(this.selected && focus){
      if(!host.nav.mapView && host.surface)host.showMap();
      host.nav.mapView=revealOpeningPlace(host.nav.mapView,this.selected.coordinate);
      if(host.mode3d.scene)host.mode3d.scene.setView({...host.mode3d.scene.getView(),center:this.selected.coordinate});
      else if(!host.mode3d.active && host.active)host.draw();
    }
    this.emit(this.selected?.id || null);
    this.renderContact();
    this.refresh();
    host.querySelector('[data-broker-contact] strong')?.focus({preventScroll:true});
  }

  renderContact(){
    const host=this.host,panel=host.querySelector('[data-broker-contact]');
    if(!panel)return;
    const row=this.selected, title=panel.querySelector('strong'), body=panel.querySelector('[data-broker-body]');
    body.replaceChildren();
    panel.hidden=false;
    title.textContent=row ? row.name : '주변 중개사무소 '+number.format(this.choices.length)+'곳';
    if(!row){
      for(const choice of this.choices){
        const button=document.createElement('button');
        button.type='button';button.dataset.brokerChoice=choice.id;button.textContent=choice.name;
        body.append(button);
      }
      return;
    }
    const address=document.createElement('p');
    address.textContent=[row.address,Number.isFinite(row.meters) && '후보 기준점 '+number.format(row.meters)+'m'].filter(Boolean).join(' · ');
    body.append(address);
    if(row.phone){
      const call=document.createElement('a');
      call.className='broker-call';call.href='tel:'+row.phone.replace(/\D/g,'');
      call.textContent='전화 '+row.phone;body.append(call);
      if(row.phoneSourceUrl){
        const phoneSource=document.createElement('a');
        phoneSource.href=row.phoneSourceUrl;phoneSource.rel='noopener noreferrer';phoneSource.target='_blank';
        phoneSource.textContent=['전화 출처',row.phoneAsOf].filter(Boolean).join(' · ')+' ↗';
        body.append(phoneSource);
      }
    }else{
      const empty=document.createElement('span');empty.textContent='공개 전화번호 없음';body.append(empty);
      if(row.lookupUrl){
        const lookup=document.createElement('a');
        lookup.href=row.lookupUrl;lookup.rel='noopener noreferrer';lookup.target='_blank';
        lookup.textContent='공식 연락처 조회 ↗';body.append(lookup);
      }
    }
    if(row.sourceUrl){
      const source=document.createElement('a');
      source.href=row.sourceUrl;source.rel='noopener noreferrer';source.target='_blank';
      source.textContent=[row.asOf,'등록자료 ↗'].filter(Boolean).join(' · ');
      body.append(source);
    }
  }

  draw(view){
    const layer=this.host.querySelector('[data-broker-pins]'),priority=this.host.querySelector('[data-broker-priority]');
    if(!layer || !priority)return;
    layer.replaceChildren();priority.replaceChildren();
    const unit=view.w/view.pixelWidth;
    this.groups=this.enabled ? brokerGroups(this.rows,p=>{
      const [x,y]=mapProjection.toXY(...p);return {x:(x-view.x)/unit,y:(y-view.y)/unit};
    },view.pixelWidth,view.pixelWidth*view.ratio,this.selected?.id) : [];
    for(const [i,group] of this.groups.entries()){
      const el=pin(group,i,false);
      el.setAttribute('transform','translate('+mapProjection.toXY(...group.coordinate).join(' ')+') scale('+unit+')');
      (group.selected?priority:layer).append(el);
    }
  }

  attachScene(map,Marker,clearHover){
    let markers=[];
    const clear=()=>{for (const marker of markers)marker.remove();markers=[];};
    const render=()=>{
      if(this.host.previewMarker?.hasAttribute('data-broker-pin'))this.host.hideMarkerPreview();
      clear();
      if(!this.enabled)return;
      const box=map.getContainer();
      const groups=brokerGroups(this.rows,p=>map.project(p),box.clientWidth,box.clientHeight,this.selected?.id);
      for(const [i,group] of groups.entries()){
        const button=pin(group,i,true);
        button.addEventListener('pointerenter',clearHover);button.addEventListener('focus',clearHover);
        button.addEventListener('mousemove',e=>{if(!e.buttons)e.stopPropagation();});
        button.addEventListener('pointerdown',e=>e.stopPropagation());
        button.addEventListener('click',e=>{e.stopPropagation();this.choose(group.rows);});
        markers.push(new Marker({element:button}).setLngLat(group.coordinate).addTo(map));
      }
    };
    this.drawScene=render;
    map.on('moveend',render);render();
    return ()=>{map.off('moveend',render);clear();if(this.drawScene===render)this.drawScene=null;};
  }
}

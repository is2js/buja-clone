import {mapProjection,visibleMapTiles,zoomMapView} from '../map.js';
import {compactOpeningMonth} from '../clinic-marker-label.js';
import {distanceMeters} from '../walking.js';
import {studyFocusPeers,studyMarkers,studyOverview} from './study-map-view.js';
import './study-map.css';

const number=new Intl.NumberFormat('ko');
function describe(row,kind) {
  return kind==='anchor' ? (row.anchorName || row.name) :
    row.name+' · '+(row.dateKind || '개설일')+' '+compactOpeningMonth(row.openedOn);
}
class StudyClinicMap extends HTMLElement {
  connectedCallback(){
    if(this.frame) return;
    this.innerHTML=`
      <div class="study-map-bar"><strong data-map-heading>임장 지도</strong><span data-distance></span></div>
      <div class="study-map-frame" role="group" aria-label="선택한 한의원과 기점 주변 임장 지도">
        <div class="study-map-tiles" aria-hidden="true"></div><div class="study-map-scene"></div><div class="study-map-pins"></div>
        <div class="study-map-controls"><button type="button" data-zoom="1" aria-label="임장 지도 확대">+</button><button type="button" data-zoom="-1" aria-label="임장 지도 축소">−</button><button type="button" data-fit aria-label="선택한 한의원과 기점 함께 보기" title="기점과 선택 기관 맞춤">⌖</button></div>
        <div class="study-map-peek" hidden><div data-preview></div><button type="button" data-close aria-label="지도 이름표 닫기">×</button></div>
        <a class="study-map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap 기여자</a>
      </div>
      <div class="study-map-key"><span class="key-selected">선택 한의원</span><span class="key-neighbour" title="선택 기관 또는 기점 500m 안의 한의원">주변 한의원</span><span class="key-anchor">기점</span></div>
      <p class="study-map-status" role="status"></p>`;
    this.frame=this.querySelector('.study-map-frame');
    this.tilePane=this.querySelector('.study-map-tiles');
    this.stage=this.querySelector('.study-map-scene');
    this.pinPane=this.querySelector('.study-map-pins');
    this.peek=this.querySelector('.study-map-peek');
    this.status=this.querySelector('.study-map-status');
    this.querySelector('[data-fit]').onclick=()=>this.fit();
    for(const button of this.querySelectorAll('[data-zoom]')) button.onclick=()=>{
      const delta=Number(button.dataset.zoom);
      if(this.scene)this.scene.zoomBy(delta);
      else if(this.view){this.view=zoomMapView(this.view,2**-delta);this.flatTiles();this.draw();}
    };
    this.querySelector('[data-close]').onclick=()=>this.hidePreview();
    this.frame.onkeydown=event=>{if(event.key==='Escape')this.hidePreview();};
    this.frame.oncontextmenu=event=>event.preventDefault();
    this.stage.onpointerdown=()=>this.hidePreview();
    this.sizeObserver=new ResizeObserver(()=>this.fit());this.sizeObserver.observe(this.frame);
    this.visibility=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){this.near=true;this.open();this.visibility?.disconnect();}
    },{rootMargin:'200px'});
    this.visibility.observe(this);
    this.markers=[];this.fit();
  }
  disconnectedCallback(){
    this.sizeObserver?.disconnect();this.visibility?.disconnect();
    this.stopScene();this.frame=null;this.near=false;this.flat=false;
  }
  stopScene(){
    this.ticket=null;clearTimeout(this.sceneTimeout);this.scene?.remove();this.scene=null;
  }
  setSelection(clinic,anchor,rows){
    if(this.clinic===clinic && this.anchor===anchor && this.rows===rows && this.markers?.length) return;
    this.clinic=clinic;this.anchor=anchor;this.rows=rows;
    if(!this.frame) return;
    this.buildingInfo='';this.streetInfo='';
    if(!this.flat)this.showStatus();
    this.buildPins();this.fit();this.open();
  }
  buildPins(){
    this.hidePreview();
    const groups=studyMarkers(this.clinic,this.anchor,this.rows);
    this.focusPeers=groups.length?studyFocusPeers(this.clinic,this.anchor,groups):[];
    this.markers=groups.map(group=>{
      const button=document.createElement('button');
      button.type='button';button.className='study-map-pin is-'+group.kind;
      button.dataset.kind=group.kind;button.dataset.id=group.rows[0].id;
      const names=group.rows.map(row=>describe(row,group.kind)).join(' / ');
      button.setAttribute('aria-label',names);
      if(group.kind!=='neighbour'){
        const row=group.rows[0],label=document.createElement('span');label.className='pin-name';
        label.textContent=group.kind==='anchor' && row.type==='bus' ? (row.anchorName || row.name) : row.name;
        button.append(label);
      }
      button.onpointerenter=event=>{if(event.pointerType==='mouse' && !this.pinned)this.showPreview(group);};
      button.onpointerleave=()=>{if(!this.pinned)this.hidePreview();};
      button.onfocus=()=>{if(!this.pinned)this.showPreview(group);};
      button.onblur=()=>{if(!this.pinned)this.hidePreview();};
      button.onclick=()=>{if(this.pinned===group)this.hidePreview();else{this.pinned=group;this.showPreview(group);}};
      return {group,button};
    });
    this.pinPane.replaceChildren(...this.markers.map(m=>m.button));
    const distance=this.markers.length ? this.clinic.anchors?.find(item=>item.id===this.anchor.id)?.meters ??
      Math.ceil(distanceMeters(this.clinic.coordinate,this.anchor.coordinate)) : null;
    this.querySelector('[data-distance]').textContent=distance==null?'좌표 미확인':'직선 '+number.format(distance)+'m';
    this.querySelector('.key-anchor').textContent=this.anchor?.type==='bus'?'버스정류장':'역';
  }
  showPreview(group){
    const lines=group.rows.map(row=>{const label=document.createElement('div');label.textContent=describe(row,group.kind);return label;});
    this.peek.querySelector('[data-preview]').replaceChildren(...lines);
    this.peek.hidden=false;
  }
  hidePreview(){this.pinned=null;if(this.peek)this.peek.hidden=true;}
  fit(){
    if(!this.frame) return;
    // Alpine can set properties before the element is attached.
    if(this.clinic && !this.markers?.length)this.buildPins();
    const width=this.frame.clientWidth,height=this.frame.clientHeight;
    if(!width || !height)return;
    this.view=studyOverview(this.clinic,this.anchor,width,height,this.focusPeers);
    if(!this.view){
      this.missingCoordinates=Boolean(this.clinic);
      if(this.missingCoordinates)this.status.textContent='기관 또는 기점 좌표를 확인할 수 없습니다.';
      return;
    }
    if(this.missingCoordinates){this.missingCoordinates=false;this.showStatus();}
    if(this.scene)this.scene.fit(this.view,[this.clinic.coordinate,this.anchor.coordinate,...this.focusPeers]);
    else if(this.flat)this.flatTiles();
    this.draw();
  }
  draw(){
    if(!this.view || !this.frame) return;
    const w=this.frame.clientWidth,h=this.frame.clientHeight;
    const labels=[];
    for(const {group,button} of this.markers){
      const coordinate=group.coordinate;
      let x,y;
      if(this.scene && this.ready){({x,y}=this.scene.project(coordinate));}
      else{
        const [px,py]=mapProjection.toXY(...coordinate);
        x=(px-this.view.x)*w/this.view.w;y=(py-this.view.y)*w/this.view.w;
      }
      const visible=x>=0 && y>=0 && x<=w && y<=h;
      button.hidden=!visible;if(!visible)continue;
      button.style.left=x+'px';button.style.top=y+'px';
      if(group.kind!=='neighbour'){
        const label=button.firstElementChild;
        const labelWidth=label.offsetWidth;
        const left=Math.max(4,Math.min(w-labelWidth-4,x-labelWidth/2));
        label.style.left=(left-x+button.offsetWidth/2)+'px';
        labels.push({label,y,kind:group.kind});
      }
    }
    // Put names on opposite sides when station and clinic are a few doors apart.
    for(const point of labels){
      const other=labels.find(item=>item!==point);
      let below=other && point.y!==other.y ? point.y>other.y : point.kind==='anchor';
      if(point.y<30)below=true;
      if(point.y>h-31)below=false;
      point.label.classList.toggle('pin-below',below);
    }
  }
  flatTiles(){
    if(!this.view) return;
    const px=this.frame.clientWidth/this.view.w;
    const tiles=visibleMapTiles(this.view,'osm').map(tile=>{
      const img=document.createElement('img');img.src=tile.href;img.alt='';img.draggable=false;
      img.style.cssText='left:'+(tile.x-this.view.x)*px+'px;top:'+(tile.y-this.view.y)*px+'px;width:'+tile.width*px+'px;height:'+tile.height*px+'px';
      img.onerror=()=>{img.hidden=true;};return img;
    });
    this.tilePane.replaceChildren(...tiles);
  }
  async open(){
    if(!this.view || !this.near || !this.isConnected || this.ticket || this.flat) return;
    const ticket={};this.ticket=ticket;this.ready=false;
    const current=()=>this.ticket===ticket && this.isConnected;
    const fallback=()=>{
      if(!current())return;
      this.stopScene();this.ready=false;this.flat=true;this.stage.replaceChildren();
      this.dataset.mode='2d';this.querySelector('[data-map-heading]').textContent='2D 임장 지도';
      this.status.textContent='3D를 열 수 없어 위치를 평면에 표시합니다.';this.fit();
    };
    this.sceneTimeout=setTimeout(fallback,14000);
    try{
      const {createStudyScene}=await import('./study-map-engine.js');
      if(!current())return;
      this.scene=createStudyScene(this.stage,this.view,{
        ready:()=>{if(!current())return;clearTimeout(this.sceneTimeout);this.ready=true;this.dataset.mode='3d';
          this.querySelector('[data-map-heading]').textContent='3D 임장 지도';this.fit();},
        move:()=>{if(current())this.draw();},failed:fallback,
        buildings:(count,partial)=>{if(current()){
          this.buildingInfo=partial?'건물 일부 미수록':count?'':'이 범위의 높이 자료 없음';this.showStatus();}},
        roadsFailed:()=>{if(current()){this.streetInfo='도로 타일 일부 미표시';this.showStatus();}},
      });
      this.fit();
    }catch{fallback();}
  }
  showStatus(){
    this.status.textContent=[this.buildingInfo,this.streetInfo].filter(Boolean).join(' · ');
  }
}
customElements.define('study-clinic-map',StudyClinicMap);

import {createMapNavigation, zoomMapView} from '../map.js';
import {validCoordinate} from '../clinic-notebook.js';
import {clinicGroupStatus, clinicPreviewLines, clinicPreviewText, renderClinicPreview} from '../clinic-marker-label.js';

const width=260, height=240, radiusPixels=101;
const fullView={x:0,y:0,w:width,ratio:height/width,pixelWidth:width};
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function constrainDistribution(view){
  return {...view,x:clamp(view.x,0,width-view.w),y:clamp(view.y,0,height-view.w*view.ratio)};
}
export function zoomDistribution(view,factor,anchor){
  const nextWidth=clamp(view.w*factor,width/8,width);
  return constrainDistribution(zoomMapView(view,nextWidth/view.w,anchor));
}
export function distributionGroups(center,rows,radius){
  if(!validCoordinate(center))return [];
  const latScale=6371008.8*Math.PI/180, lonScale=latScale*Math.cos(center[1]*Math.PI/180);
  const groups=new Map();
  for(const [index,row] of rows.entries()){
    if(!validCoordinate(row.coordinate))continue;
    const [lng,lat]=row.coordinate, key=row.coordinate.join(',');
    if(!groups.has(key))groups.set(key,{key,x:width/2+(lng-center[0])*lonScale/radius*radiusPixels,
      y:height/2-(lat-center[1])*latScale/radius*radiusPixels,entries:[]});
    groups.get(key).entries.push({row,index});
  }
  return [...groups.values()];
}

function svgElement(tag,attrs={},text){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  if(text!=null)node.textContent=text;
  return node;
}

if(globalThis.customElements)customElements.define('clinic-distribution',class extends HTMLElement {
  connectedCallback(){
    if(this.svg)return;
    this.svg=this.querySelector('.distribution-map');
    this.tooltip=this.querySelector('.distribution-tooltip');
    this.picker=this.querySelector('[data-plot-picker]');
    this.nav=createMapNavigation(zoomDistribution,{rightDrag:true});
    this.nav.mapView={...fullView};
    this.nav.renderMap=()=>{this.hidePreview();this.paintView();};
    const svg=this.svg;
    svg.addEventListener('pointerdown',e=>this.nav.onMapPointerDown(e));
    svg.addEventListener('pointermove',e=>this.nav.onMapPointerMove(e));
    svg.addEventListener('pointerup',e=>this.nav.onMapPointerUp(e));
    svg.addEventListener('pointercancel',e=>this.nav.onMapPointerCancel(e));
    svg.addEventListener('lostpointercapture',e=>{
      if(e.target===svg)this.nav.onMapPointerCancel(e);
    });
    svg.addEventListener('contextmenu',e=>{if(e.button===2)e.preventDefault();});
    svg.addEventListener('wheel',e=>this.nav.onMapWheel(e),{passive:false});
    svg.addEventListener('keydown',e=>{
      const group=this.groupFrom(e.target);
      if(group && ['Enter',' '].includes(e.key)){e.preventDefault();this.activate(group,true);return;}
      const pan={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(pan){
        e.preventDefault();
        const view=this.nav.mapView;
        this.nav.mapView={...view,x:view.x+pan[0]*view.w*.18,y:view.y+pan[1]*view.w*.18};
        this.nav.renderMap();
      }else if(['+','=','-','Home'].includes(e.key)){
        e.preventDefault();
        this.changeZoom(e.key==='Home'?'reset':e.key==='-'?'out':'in');
      }else if(e.key==='Escape'){this.hidePreview();this.closePicker(true);}
    });
    svg.addEventListener('click',e=>{
      if(e.button!==0 || (this.nav.mapDidDrag && e.detail>0))return;
      const group=this.groupFrom(e.target);
      if(group)this.activate(group,false);
      else {this.hidePreview();this.closePicker(false);}
    });
    for(const type of ['pointerover','focusin'])svg.addEventListener(type,e=>{
      const group=this.groupFrom(e.target);
      if(group && (!this.nav.mapDrag || !this.nav.mapDidDrag))this.preview(group);
    });
    for(const type of ['pointerout','focusout'])svg.addEventListener(type,e=>{
      if(this.groupFrom(e.target)!==this.groupFrom(e.relatedTarget))this.hidePreview();
    });
    for(const button of this.querySelectorAll('[data-plot-zoom]')){
      button.addEventListener('click',()=>this.changeZoom(button.dataset.plotZoom));
    }
    this.picker.querySelector('[data-plot-close]').addEventListener('click',()=>this.closePicker(true));
    this.picker.addEventListener('keydown',e=>{if(e.key==='Escape')this.closePicker(true);});
    this.addEventListener('focusout',e=>{if(e.relatedTarget && !this.contains(e.relatedTarget))this.closePicker(false);});
  }
  changeZoom(action){
    this.closePicker(false);
    this.nav.mapView=action==='reset'?{...fullView}:zoomDistribution(this.nav.mapView,action==='in'?1/1.6:1.6);
    this.nav.renderMap();
  }
  setData(site,rows,radius,selectedIndex,category){
    const key=site.id+'/'+radius, changed=key!==this.areaKey;
    if(changed){
      this.nav.onMapPointerCancel();
      this.nav.mapView={...fullView};this.areaKey=key;
    }
    this.hidePreview();
    this.closePicker(false);
    const previous=this.selection;
    this.selection=rows[selectedIndex]?.id;
    const groups=distributionGroups(site.coordinate,rows,radius);
    this.groups=groups;this.radius=radius;
    this.world=svgElement('g');
    const world=this.world;
    for(const scale of [.5,1])world.append(svgElement('circle',{cx:130,cy:120,r:radiusPixels*scale,class:'plot-ring'}));
    world.append(svgElement('path',{d:'M24 120H236 M130 14V226',class:'plot-axes'}));
    const hits=svgElement('g',{'aria-hidden':'true'}), points=svgElement('g');
    world.append(hits,points);
    for(const [i,group] of groups.entries()){
      const {x,y,entries}=group, position='translate('+x+' '+y+')';
      const hit=svgElement('g',{transform:position,'data-plot-point':i});
      hit.append(svgElement('circle',{class:'plot-glyph',r:10,fill:'transparent',cursor:'pointer'}));
      hits.append(hit);
      const chosen=entries.find(entry=>entry.index===selectedIndex)?.row;
      const selected=Boolean(chosen);
      const rows=entries.map(entry=>entry.row);
      const status=clinicGroupStatus(rows);
      const lines=clinicPreviewLines(rows,4,chosen);
      group.lines=lines;
      const marker=svgElement('g',{'data-plot-point':i,transform:position,
        class:'distribution-point '+category(rows.find(row=>!row.closedOn) || rows[0])+(status.closed?' is-closed':''),role:'button','aria-pressed':selected,
        'aria-label':entries.length>1?'같은 위치의 의료기관 '+entries.length+'곳 · '+clinicPreviewText(lines):clinicPreviewText(lines)});
      const glyph=svgElement('g',{class:'plot-glyph'});
      const count=entries.length, r=count>1?7.3:3.8;
      if(status.recent)glyph.append(svgElement('circle',{class:'plot-opening-ring',r:r+2.2}));
      glyph.append(svgElement('circle',{class:'distribution-dot',r,fill:'var(--marker-color)',stroke:'#09191c','stroke-width':1}));
      if(status.mixed)glyph.append(svgElement('circle',{class:'plot-closure-mark',r:2.8,cx:-r,cy:r}));
      if(count>1)glyph.append(svgElement('text',{class:'plot-count','text-anchor':'middle',y:3},count));
      if(selected)glyph.append(svgElement('circle',{r:r+4.8,fill:'none',stroke:chosen.closedOn?'#c4d6d4':'#fff3d3',
        'stroke-width':1.5,'stroke-dasharray':chosen.closedOn?'2 2':'none','pointer-events':'none'}));
      marker.append(glyph);points.append(marker);group.marker=marker;
      if(selected && !changed && this.selection!==previous){
        const view=this.nav.mapView, h=view.w*view.ratio, margin=view.w*.07;
        if(x<view.x+margin || x>view.x+view.w-margin || y<view.y+margin || y>view.y+h-margin)
          this.nav.mapView=constrainDistribution({...view,x:x-view.w/2,y:y-h/2});
      }
    }
    const origin=svgElement('g',{transform:'translate(130 120)','pointer-events':'none'});
    origin.append(svgElement('path',{class:'plot-glyph',d:'M0 -6 6 0 0 6 -6 0Z',fill:'#ffda80',stroke:'#142225','stroke-width':1.5}));
    world.append(origin);
    this.bar=svgElement('path',{class:'plot-scale'});
    this.caption=svgElement('text',{x:8,y:225,class:'plot-caption'});
    this.svg.replaceChildren(world,svgElement('text',{x:130,y:12,'text-anchor':'middle',class:'plot-caption'},'북'),
      svgElement('text',{x:250,y:123,class:'plot-caption'},'동'),this.bar,this.caption);
    this.paintView();
  }
  paintView(){
    if(!this.world)return;
    const v=this.nav.mapView=constrainDistribution(this.nav.mapView), scale=width/v.w;
    this.world.setAttribute('transform','scale('+scale+') translate('+(-v.x)+' '+(-v.y)+')');
    this.world.style.setProperty('--plot-inverse',1/scale);
    this.querySelector('[data-plot-level]').textContent=Math.round(scale*10)/10+'배';
    this.querySelector('[data-plot-zoom="out"]').disabled=scale<=1;
    this.querySelector('[data-plot-zoom="in"]').disabled=scale>=8;
    this.querySelector('[data-plot-zoom="reset"]').disabled=scale<=1;
    for(const {x,y,marker} of this.groups){
      const visible=x>=v.x && x<=v.x+v.w && y>=v.y && y<=v.y+v.w*v.ratio;
      marker.setAttribute('tabindex',visible?'0':'-1');
      marker.setAttribute('aria-hidden',String(!visible));
    }
    const meters=[5,10,20,50,100,200,500].filter(value=>value*scale*radiusPixels/this.radius<=62).at(-1);
    const end=8+meters*scale*radiusPixels/this.radius;
    this.bar.setAttribute('d','M8 229v4H'+end+'v-4');
    this.caption.textContent=meters+'m';
  }
  groupFrom(node){
    const index=node?.closest?.('[data-plot-point]')?.dataset.plotPoint;
    return index!=null ? this.groups[index] : null;
  }
  preview(group){
    renderClinicPreview(this.tooltip,group.lines);
    this.tooltip.hidden=false;
    const box=this.getBoundingClientRect(), dot=group.marker.getBoundingClientRect();
    const left=dot.left+dot.width/2-box.left-this.tooltip.offsetWidth/2;
    this.tooltip.style.left=clamp(left,4,Math.max(4,box.width-this.tooltip.offsetWidth-4))+'px';
    const above=dot.top-box.top-this.tooltip.offsetHeight-5;
    this.tooltip.style.top=(above>=0?above:dot.bottom-box.top+5)+'px';
  }
  hidePreview(){this.tooltip.hidden=true;}
  select(index){this.dispatchEvent(new CustomEvent('distribution-select',{bubbles:true,detail:{index}}));}
  activate(group,keyboard){
    this.hidePreview();
    if(group.entries.length===1){
      this.select(group.entries[0].index);
      if(keyboard)this.groups.find(g=>g.key===group.key)?.marker.focus({preventScroll:true});
      return;
    }
    this.pickerGroup=group;
    this.picker.querySelector('b').textContent='같은 위치의 의료기관 '+group.entries.length+'곳';
    const list=this.picker.querySelector('[data-plot-members]');
    list.replaceChildren();
    for(const {row,index} of group.entries){
      const choice=document.createElement('button');choice.type='button';
      renderClinicPreview(choice,clinicPreviewLines([row]));
      choice.addEventListener('click',()=>{
        this.select(index);
        this.groups.find(g=>g.key===group.key)?.marker.focus({preventScroll:true});
      });
      list.append(choice);
    }
    this.picker.hidden=false;
    if(keyboard)list.firstElementChild.focus({preventScroll:true});
  }
  closePicker(focus){
    const group=this.pickerGroup;
    this.picker.hidden=true;this.pickerGroup=null;
    if(focus && group)group.marker.focus({preventScroll:true});
  }
});

import {mapProjection} from '../map.js';
import {amount} from './rental-comparison.js';

const ns='http://www.w3.org/2000/svg';
function svg(name,attributes) {
  const element=document.createElementNS(ns,name);
  for(const [key,value] of Object.entries(attributes))element.setAttribute(key,value);
  return element;
}
export class RentalPins {
  constructor(onPick) {this.onPick=onPick;this.groups=[];}

  set(items) {
    const groups=new Map();
    for(const item of items.filter(item=>item.current && item.distance!==null)) {
      const key=item.coordinate.join(',');
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(item);
    }
    this.groups=[...groups.values()];
    this.refreshScene?.();
  }

  label(rows) {
    const row=rows[0];
    return (row.geoKind==='approx'?'광고상 대략 위치 · ':'')+row.headline+' · 월세 '+amount(row.rent)+(rows.length>1?' 외 '+(rows.length-1)+'건':'');
  }

  draw(layer,view) {
    const unit=view.w/view.pixelWidth;
    layer.replaceChildren(...this.groups.map((rows,i)=>{
      const transform='translate('+mapProjection.toXY(...rows[0].coordinate).join(' ')+') scale('+unit+')';
      const group=svg('g',{class:'rental-svg-pin',transform,role:'button',tabindex:0,'data-rental-pin':i,'aria-label':this.label(rows)});
      group.append(svg('rect',{x:-22,y:-35,width:44,height:44,fill:'transparent'}));
      group.append(svg('path',{d:'M-21 -31 Q-21 -35 -17 -35 H17 Q21 -35 21 -31 V-12 Q21 -8 17 -8 H5 L0 0 -5 -8 H-17 Q-21 -8 -21 -12Z'}));
      const label=svg('text',{x:0,y:-17,'text-anchor':'middle'});label.textContent='임대 '+rows.length;
      const title=svg('title',{});title.textContent=this.label(rows);group.append(label,title);
      return group;
    }));
  }

  attachScene(map,Marker,clearHover) {
    let markers=[];
    const clear=()=>{markers.forEach(marker=>marker.remove());markers=[];};
    this.refreshScene=()=>{
      clear();
      this.groups.forEach((rows,i)=>{
        const button=document.createElement('button');button.type='button';button.className='rental-scene-pin';
        button.textContent='임대 '+rows.length;button.title=this.label(rows);button.setAttribute('aria-label',button.title);
        button.dataset.rentalPin=i;
        button.addEventListener('pointerenter',clearHover);
        button.addEventListener('focus',clearHover);
        button.addEventListener('pointerdown',event=>event.stopPropagation());
        button.addEventListener('click',event=>{event.stopPropagation();this.onPick(rows);});
        markers.push(new Marker({element:button,anchor:'bottom'}).setLngLat(rows[0].coordinate).addTo(map));
      });
    };
    this.refreshScene();
    return ()=>{clear();this.refreshScene=null;};
  }
}

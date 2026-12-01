import {loadBuildingManifest, loadBuildingTile, visibleBuildingTiles} from '../building-data.js';
import {buildingDisplayInfo, commercialColor, commercialUseNote, isOsmCommercial} from '../building-ui.js';
import {SVG_WORLD_WIDTH, footprintPath, toLL} from '../map-projection.js';

const maxShapes = 350;
const shapes = new WeakMap();
const insideView = ([w,s,e,n], [x1,y1,x2,y2]) => w <= x2 && e >= x1 && s <= y2 && n >= y1;

function outline(feature) {
  if (shapes.has(feature)) return shapes.get(feature);
  const geometry = feature.geometry;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const bounds = [Infinity,Infinity,-Infinity,-Infinity];
  for (const polygon of polygons) for (const [x,y] of polygon[0]) {
    bounds[0]=Math.min(bounds[0],x); bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x); bounds[3]=Math.max(bounds[3],y);
  }
  const shape = {id:feature.properties.id, bounds, path:footprintPath(geometry),
    label:buildingDisplayInfo(feature.properties).title + ' · ' + commercialUseNote};
  shapes.set(feature,shape);
  return shape;
}

export class CommercialOutlines {
  constructor(layer,root,report,{manifest=loadBuildingManifest,tile=loadBuildingTile}={}) {
    Object.assign(this,{layer,root,report,manifest,tile});
    this.key='';
    this.rendered='';
    this.revision=0;
  }

  async update(view) {
    const close = view && view.pixelWidth > 0 && Math.log2(SVG_WORLD_WIDTH*view.pixelWidth/(512*view.w)) >= 15.5;
    const key = close ? [view.x,view.y,view.w,view.ratio].join('/') : '';
    if (key===this.key) return;
    this.key=key;
    const revision=++this.revision;
    if (!key) {
      this.layer.replaceChildren(); this.rendered=''; this.report('');
      return;
    }
    const [w,n]=toLL(view.x,view.y), [e,s]=toLL(view.x+view.w,view.y+view.w*view.ratio);
    const bounds=[w,s,e,n];
    try {
      const manifest=await this.manifest(this.root);
      if (revision!==this.revision) return;
      const tiles=visibleBuildingTiles(manifest,bounds);
      if (tiles.length>36) {
        this.layer.replaceChildren(); this.rendered=''; this.report('더 확대하면 상업·판매 건물 외곽이 표시됩니다.');
        return;
      }
      const results=await Promise.allSettled(tiles.map(tile=>this.tile(tile,{root:this.root})));
      if (revision!==this.revision) return;
      const visible=[];
      for (const result of results) if (result.status==='fulfilled') {
        for (const feature of result.value) if (isOsmCommercial(feature.properties)) {
          const shape=outline(feature);
          if (shape.path && insideView(bounds,shape.bounds)) visible.push(shape);
        }
      }
      if (visible.length>maxShapes) {
        const distance=shape=>((shape.bounds[0]+shape.bounds[2]-w-e)/(e-w))**2 + ((shape.bounds[1]+shape.bounds[3]-s-n)/(n-s))**2;
        visible.sort((a,b)=>distance(a)-distance(b) || String(a.id).localeCompare(String(b.id)));
      }
      const kept=visible.slice(0,maxShapes), rendered=kept.map(shape=>shape.id).join('|');
      if (this.rendered!==rendered) {
        const doc=this.layer.ownerDocument, paths=doc.createDocumentFragment();
        for (const shape of kept) {
          const path=doc.createElementNS('http://www.w3.org/2000/svg','path');
          path.setAttribute('d',shape.path);
          path.setAttribute('role','button'); path.setAttribute('tabindex','0'); path.setAttribute('aria-label',shape.label);
          path.setAttribute('fill',commercialColor); path.setAttribute('fill-rule','evenodd');
          path.dataset.commercialFootprint=shape.id; path.dataset.clinicPreview=shape.label;
          paths.append(path);
        }
        this.layer.replaceChildren(paths); this.rendered=rendered;
      }
      const partial=results.some(result=>result.status==='rejected');
      this.report(partial ? '일부 상업·판매 건물 외곽을 불러오지 못했습니다.' :
        visible.length>maxShapes ? '화면 중심 가까운 상업·판매 건물 '+maxShapes+'개를 표시합니다.' : '');
      if (partial) this.key=null; // The next redraw can retry the failed tiles.
    } catch {
      if (revision!==this.revision) return;
      this.key=null; this.rendered=''; this.layer.replaceChildren();
      this.report('상업·판매 건물 외곽을 불러오지 못했습니다.');
    }
  }
}

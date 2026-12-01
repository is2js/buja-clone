import test from 'node:test';
import assert from 'node:assert/strict';
import {CommercialOutlines} from '../src/opening-guide/commercial-buildings.js';
import {commercialUseNote, createBuildingCard, isOsmCommercial} from '../src/building-ui.js';
import {cameraToSvgView} from '../src/scene3d.js';

const center=[127.115,37.351], close=cameraToSvgView(center,17), wide=cameraToSvgView(center,13);
function feature(kind, source='OpenStreetMap', x=center[0]) {
  const y=center[1], box=[[x,y],[x+.0001,y],[x+.0001,y+.0001],[x,y+.0001],[x,y]];
  return {type:'Feature',properties:{kind,source,id:kind+'-'+x,name:'<상가>'},geometry:{type:'Polygon',coordinates:[box]}};
}
function nodes() {
  const node=()=>({children:[],attrs:{},dataset:{},classList:{add(){}},append(child){this.children.push(child);},appendChild(child){this.append(child);},
    setAttribute(key,value){this.attrs[key]=value;},replaceChildren(fragment){this.children=fragment?.children || [];}});
  const doc={createElement:node,createElementNS:node,createDocumentFragment:node};
  const layer=node(); layer.ownerDocument=doc;
  return {layer,doc};
}
const manifest=async()=>({tileSize:.02,tiles:[{id:'site',bounds:[127.11,37.35,127.13,37.37]}]});

test('commercial building hints require the published OSM source and an explicit use tag',()=>{
  const {doc}=nodes();
  for (const kind of ['commercial','retail']) {
    const f=feature(kind);
    assert.equal(isOsmCommercial(f.properties),true);
    for (const expanded of [false,true]) {
      const card=createBuildingCard(f.properties,{expanded,showOsmUse:true,document:doc});
      assert.equal(card.children.find(p=>p.className==='building-info-use').textContent,commercialUseNote);
      assert.equal(card.children[0].textContent,'<상가>');
    }
    assert.equal(createBuildingCard(f.properties,{document:doc}).children.some(p=>p.className==='building-info-use'),false);
  }
  for (const f of [feature('yes'),feature('retail','vworld'),feature('office'),feature('commercial','')])
    assert.equal(isOsmCommercial(f.properties),false);
});

test('zoomed candidate maps display only visible tagged polygons and do not re-fetch on clinic selection',async()=>{
  const {layer}=nodes(); let calls=0;
  const render=new CommercialOutlines(layer,'test/',()=>{},{manifest,tile:async()=>{
    calls++; return [feature('retail'),feature('office'),feature('retail','OpenStreetMap',129)];
  }});
  await render.update(wide);
  assert.equal(calls,0);
  await render.update(close);
  assert.equal(layer.children.length,1);
  assert.equal(layer.children[0].attrs['fill-rule'],'evenodd');
  assert.match(layer.children[0].dataset.clinicPreview,/상가.*공실 미확인/);
  await render.update({...close});
  assert.equal(calls,1);
  await render.update(null);
  assert.equal(layer.children.length,0);
});

test('switching modes invalidates pending buildings and a failed tile can retry',async()=>{
  const {layer}=nodes(), messages=[];
  let release, attempt=0;
  const render=new CommercialOutlines(layer,'test/',m=>messages.push(m),{manifest,tile:async()=>{
    if (++attempt===1) return new Promise(resolve=>{release=resolve;});
    if (attempt===2) throw new Error('tile');
    return [feature('commercial')];
  }});
  const pending=render.update(close);
  await new Promise(resolve=>setImmediate(resolve));
  await render.update(null);
  release([feature('commercial')]); await pending;
  assert.equal(layer.children.length,0);
  await render.update(close);
  assert.match(messages.at(-1),/불러오지 못/);
  await render.update(close);
  assert.equal(layer.children.length,1);
});

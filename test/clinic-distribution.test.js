import test from 'node:test';
import assert from 'node:assert/strict';
import {constrainDistribution,distributionGroups,zoomDistribution} from '../src/opening-guide/distribution-plot.js';

const full={x:0,y:0,w:260,ratio:240/260,pixelWidth:260};
test('plot zoom keeps the pointer over its original position and bounds the full catchment',()=>{
  const anchor={x:.78,y:.25}, v=zoomDistribution(full,.5,anchor);
  assert.ok(Math.abs(v.x+v.w*anchor.x-260*anchor.x)<.001);
  assert.ok(Math.abs(v.y+v.w*v.ratio*anchor.y-240*anchor.y)<.001);
  assert.equal(zoomDistribution(v,.001).w,32.5);
  assert.deepEqual(zoomDistribution(v,200),full);
  assert.deepEqual(constrainDistribution({...v,x:300,y:-1}),{...v,x:130,y:0});
});

test('the plot keeps true shared positions together and retains projected distance as radius changes',()=>{
  const center=[127.2,37.3];
  const rows=[{coordinate:center},{coordinate:center},{coordinate:null},{coordinate:[127.201,37.302]}];
  const [same,nearby]=distributionGroups(center,rows,500);
  assert.deepEqual(same.entries.map(e=>e.index),[0,1]);
  assert.equal(same.x,130);assert.equal(same.y,120);
  assert.deepEqual(nearby.entries.map(e=>e.index),[3]);
  const outer=distributionGroups(center,rows,1000)[1];
  assert.ok(Math.abs((outer.x-130)-(nearby.x-130)/2)<1e-10);
  assert.ok(Math.abs((outer.y-120)-(nearby.y-120)/2)<1e-10);
});

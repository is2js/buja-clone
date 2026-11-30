import test from 'node:test';
import assert from 'node:assert/strict';
import {svgViewToCamera,cameraToSvgView} from '../src/scene3d.js';
import {createMapUIController} from '../src/map-ui.js';

test('a dong action keeps its map host and WGS84 destination after its 2D-only scope disappears', async()=>{
  const center=[127.0932,37.3459], host={};
  const ui={...createMapUIController(), mapDisplay:'2d', mapDataMode:'real',
    get $refs() {return this.mapDisplay==='2d' ? {scene3d:host} : {};},
    renderMap(){}, scheduleTerrain(){},
    async mount3d(requested,container) {
      await Promise.resolve();
      assert.equal(this.$refs.scene3d,undefined);
      assert.equal(container,host);
      const view=cameraToSvgView(requested,16,390,507);
      const camera=svgViewToCamera(view,390,507);
      assert.ok(camera.center.every((n,i)=>Math.abs(n-center[i])<1e-8));
      assert.equal(camera.zoom,16);
    },
  };
  await ui.enter3d(center);
  assert.equal(ui.mapDisplay,'3d');
});

test('portrait and expanded landscape viewports preserve geographic camera and scale',()=>{
  const center=[127.127,37.4065],zoom=15;
  for (const [width,height] of [[390,507],[1280,600],[800,380]]) {
    const view=cameraToSvgView(center,zoom,width,height);
    const camera=svgViewToCamera(view,width,height);
    assert.equal(view.ratio,height/width);
    assert.equal(view.pixelWidth,width);
    assert.ok(Math.abs(camera.center[0]-center[0])<1e-10);
    assert.ok(Math.abs(camera.center[1]-center[1])<1e-10);
    assert.ok(Math.abs(camera.zoom-zoom)<1e-10);
  }
});

test('explicit view aspect keeps legacy callers centered without a height argument',()=>{
  const view={x:1400,y:900,w:50,ratio:.6};
  const camera=svgViewToCamera(view,1000);
  const restored=cameraToSvgView(camera.center,camera.zoom,1000,600);
  for (const key of ['x','y','w']) assert.ok(Math.abs(restored[key]-view[key])<1e-8);
});

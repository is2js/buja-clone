import test from 'node:test';
import assert from 'node:assert/strict';
import {mapProjection, tileMarkup} from '../src/map.js';

// Independent check against EPSG:3857 tile pixels and the projection used to
// generate both the legal and administrative boundary paths.
function boundaryPointAt(zoom, tileX, tileY) {
  const count = 2 ** zoom;
  const lon = tileX / count * 360 - 180;
  const mercatorY = Math.PI * (1 - 2 * tileY / count);
  const lat = (2 * Math.atan(Math.exp(mercatorY)) - Math.PI / 2) * 180 / Math.PI;
  return [(lon * Math.cos(36.5 * Math.PI / 180) - 100.1684389) * 1200, (38.6136915 - lat) * 1200];
}

test('2D basemap tile edges and interior points align with the boundary projection at overview and street scale', () => {
  for (const [lon, lat, mapWidth, pixelWidth] of [
    [126.98, 37.57, 159, 440], [127.12, 37.35, 6, 440],
    [127.12, 37.35, 1.5, 440], [129.07, 35.18, 16, 1000],
  ]) {
    const [cx, cy] = mapProjection.toXY(lon, lat);
    const view = {x:cx-mapWidth/2, y:cy-mapWidth/2, w:mapWidth, pixelWidth, ratio:1};
    const tags = tileMarkup(view).match(/<image\b[^>]*>/g) || [];
    assert.ok(tags.length);
    for (const tag of tags) {
      const [,z,x,y] = tag.match(/openstreetmap\.org\/(\d+)\/(\d+)\/(\d+)\.png/);
      const attr = name => Number(tag.match(new RegExp(' ' + name + '="([^"]+)"'))[1]);
      for (const [u,v] of [[0,0],[.25,.75],[.5,.5],[1,1]]) {
        const [expectedX, expectedY] = boundaryPointAt(Number(z), Number(x)+u, Number(y)+v);
        const errorX = (attr('x') + attr('width')*u - expectedX) * pixelWidth / mapWidth;
        const errorY = (attr('y') + attr('height')*v - expectedY) * pixelWidth / mapWidth;
        // Tile corners must coincide; Mercator latitude within a tile is slightly nonlinear.
        const tolerance = v===0 || v===1 ? 1e-6 : 0.05;
        assert.ok(Math.abs(errorX)<1e-6 && Math.abs(errorY)<tolerance, `${z}/${x}/${y} at ${u},${v}: ${errorX},${errorY}px`);
      }
    }
  }
});

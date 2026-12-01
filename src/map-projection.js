// Local equirectangular coordinates used by the boundary data generators.
export const SVG_UNITS_PER_DEGREE = 1200;
const longitudeFactor = Math.cos(36.5 * Math.PI / 180);
const originX = 100.1684389, originY = -38.6136915;
export const SVG_WORLD_WIDTH = 360 * longitudeFactor * SVG_UNITS_PER_DEGREE;
export const toXY = (lon, lat) => [(lon * longitudeFactor - originX) * SVG_UNITS_PER_DEGREE, (-lat - originY) * SVG_UNITS_PER_DEGREE];
export const toLL = (x, y) => [(x / SVG_UNITS_PER_DEGREE + originX) / longitudeFactor, -(y / SVG_UNITS_PER_DEGREE + originY)];

export function footprintPath(geometry) {
  const parts = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  const paths = [];
  for (const part of parts) for (const ring of part) {
    if (ring.length < 4 || !ring.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return '';
    paths.push(ring.map(([lon,lat],i) => {
      const [x,y] = toXY(lon,lat);
      return (i ? 'L' : 'M') + x.toFixed(4) + ',' + y.toFixed(4);
    }).join('') + 'Z');
  }
  return paths.join('');
}

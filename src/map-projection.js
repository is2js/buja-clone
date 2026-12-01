// Local equirectangular coordinates used by the boundary data generators.
export const SVG_UNITS_PER_DEGREE = 1200;
const longitudeFactor = Math.cos(36.5 * Math.PI / 180);
const originX = 100.1684389, originY = -38.6136915;
export const SVG_WORLD_WIDTH = 360 * longitudeFactor * SVG_UNITS_PER_DEGREE;
export const toXY = (lon, lat) => [(lon * longitudeFactor - originX) * SVG_UNITS_PER_DEGREE, (-lat - originY) * SVG_UNITS_PER_DEGREE];
export const toLL = (x, y) => [(x / SVG_UNITS_PER_DEGREE + originX) / longitudeFactor, -(y / SVG_UNITS_PER_DEGREE + originY)];

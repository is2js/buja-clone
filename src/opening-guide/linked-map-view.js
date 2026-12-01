import {fitMapBounds, mapProjection} from '../map.js';
import {clinicRadiusRing} from '../clinic-map.js';
import {validCoordinate} from '../clinic-notebook.js';

export function openingMapRadius(coordinate, radius) {
  const ring = clinicRadiusRing(coordinate, radius).map(point => mapProjection.toXY(...point));
  if (!ring.length) return null;
  const xs = ring.map(point => point[0]), ys = ring.map(point => point[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {points:ring, bounds:[x, y, Math.max(...xs) - x, Math.max(...ys) - y]};
}

export function fitOpeningMap(circle, dimensions) {
  return circle && dimensions?.width > 0 && dimensions.height > 0
    ? fitMapBounds(circle.bounds, .13, dimensions) : null;
}

// Preserve the user's zoom. Only pan when a selection is outside the usable view.
export function revealOpeningPlace(view, point) {
  if (!view || !validCoordinate(point)) return view;
  const [x,y] = mapProjection.toXY(...point), height = view.w * view.ratio;
  const margin = Math.min(.15 * Math.min(view.w,height), 30 * view.w / view.pixelWidth);
  if (x >= view.x + margin && x <= view.x + view.w - margin &&
      y >= view.y + margin && y <= view.y + height - margin) return view;
  return {...view, x:x - view.w / 2, y:y - height / 2};
}

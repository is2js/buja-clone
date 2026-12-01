import {distanceMeters} from '../walking.js';

export function firstShopArea(areas, center) {
  let best = null, nearest = Infinity;
  for (const area of areas) {
    const meters = distanceMeters(center, area.coordinate);
    if (!best || area.count > best.count || (area.count === best.count && meters < nearest)) {
      best = area;
      nearest = meters;
    }
  }
  return best;
}

export function shopAreasForRadius(snapshot, radius) {
  const rows = snapshot.rings[radius];
  if (!Array.isArray(rows)) throw new Error('해당 반경의 상권 자료가 없습니다.');
  const areas = rows.map(([x, y, lng, lat, ...counts]) => {
    const mix = snapshot.categories.map((name, index) => ({name, count:counts[index]}))
      .filter(entry => entry.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
    return {id:x + ':' + y, coordinate:[lng, lat], count:mix.reduce((sum, entry) => sum + entry.count, 0), mix};
  }).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return {areas, total:areas.reduce((sum, area) => sum + area.count, 0),
    asOf:snapshot.asOf, cellMeters:snapshot.cellMeters};
}

export async function loadShopAreas(siteId, radius) {
  // Each candidate is a separate static chunk. Both radii reuse the same loaded module.
  const files = import.meta.glob('./shop-areas/*.json', {import:'default'});
  const load = files['./shop-areas/' + siteId + '.json'];
  if (!load) throw new Error('해당 후보지의 상권 자료가 없습니다.');
  const snapshot = await load();
  return shopAreasForRadius(snapshot, radius);
}

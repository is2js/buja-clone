import {isFieldFacility, validCoordinate} from './clinic-notebook.js';

const prefix = 'buja.frontage.v1/';

export function frontageKey(place) {
  const coords = place?.coordinate;
  if (!isFieldFacility(place) || place.kind === 'pharmacy' || !place.name?.trim() || !validCoordinate(coords)) return '';
  return prefix + encodeURIComponent(JSON.stringify([place.kind, place.name.trim(), ...coords.map(n=>n.toFixed(6))])) + '/';
}

export function koreanMinute(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600000).toISOString().slice(0,16);
}

export function frontageRecord({end, point, minutes, count}, latest = koreanMinute()) {
  const parsed = new Date(end+'Z');
  if (typeof end !== 'string' || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,16) !== end || end > latest) return null;
  if (typeof point !== 'string' || !point.trim() || point.trim().length > 60) return null;
  if (![minutes,count].every(v=>/^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v)))) return null;
  if (Number(minutes) < 1 || Number(minutes) > 1440) return null;
  return {end, point:point.trim(), minutes:Number(minutes), count:Number(count)};
}

export function readFrontage(storage, key) {
  const found = [];
  if (!key) return found;
  for (let i=0; i<storage.length; i++) {
    const id = storage.key(i);
    if (!id?.startsWith(key)) continue;
    let row;
    try { row=JSON.parse(storage.getItem(id)); } catch { continue; }
    const checked = row && frontageRecord(row);
    if (checked) found.push({...checked,id});
  }
  return found.sort((a,b)=>b.end.localeCompare(a.end) || b.id.localeCompare(a.id));
}

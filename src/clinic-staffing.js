import snapshot from './clinic-staffing-data.json' with {type:'json'};
import {CLINIC_KINDS} from './clinic-notebook.js';

export function providerStaffing(place) {
  if (!place || !Object.hasOwn(CLINIC_KINDS,place.kind)) return null;
  const counts = snapshot.byId[place.id];
  if (!Array.isArray(counts)) return null;
  const korean = place.kind==='koreanClinic' || place.kind==='koreanHospital';
  const [koreanCount,westernCount] = counts;
  const rows = [
    {label:'한의사', count:koreanCount},
    {label:'의사(의과)', count:westernCount},
  ];
  if (!korean) rows.reverse();
  return {asOf:snapshot.asOf, sourceUrl:snapshot.sourceUrl,
    rows:rows.filter((row,i)=>i===0 || row.count>0)};
}

// Private stdin contains full source rows, stdout only the compact regional comparison.
import {readFile} from 'node:fs/promises';
import {siteClinicDirectory} from '../src/clinic-lifecycle.js';
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {distanceMeters} from '../src/walking.js';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks));
const read = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
const housing = await read('public/data/real/apartments/catchment.json');
const visits = await read('src/opening-guide/station-traffic.json');
const study = await read('src/clinic-location-study/study.json');
const known = new Map(study.clinics.map(row=>[row.id,row]));
const rows = input.sites.map(site => {
  const newer = input.new.includes(site.id);
  const directory = newer ? null : siteClinicDirectory(site,input.snapshotDate,1000);
  const quarter = site.nearby.map(row=>({...row,exactMeters:distanceMeters(row.coordinate,site.coordinate)}));
  const providers = directory?.listedFacilities ?? quarter.filter(row=>row.exactMeters<=1000);
  const nearby = providers.filter(row=>row.kind==='koreanClinic' || row.kind==='clinic' && (row.orthopedics || row.pain))
    .map(row=>({id:row.id, name:row.name, coordinate:row.coordinate, kind:row.kind, openedOn:row.openedOn ?? null,
      address:row.roster?.address || row.address || known.get(row.id)?.address || null,
      meters:Math.ceil(row.exactMeters), orthopedics:!!row.orthopedics,pain:!!row.pain}))
    .sort((a,b)=>a.meters-b.meters || a.id.localeCompare(b.id));
  const homes = getApartmentCatchment(housing,site.coordinate,1000);
  const korean = nearby.filter(row=>row.kind==='koreanClinic');
  const western = nearby.length-korean.length;
  const shops = site.rings['1000'];
  const traffic = visits.sites[site.id];
  return {id:site.id, name:site.name, anchorName:site.anchorName, coordinate:site.coordinate, area:site.area,
    lines:site.lines, anchorType:site.anchorType, guideId:newer?null:site.id,
    households:homes.households, complexes:homes.complexes.length, apartmentsAsOf:homes.asOf || null,
    korean:korean.length, western, departmentMissing:shops.departmentUnknown, shops:shops.shops,
    dailyShops:shops.shopMix.filter(row=>['소매','교육','수리·개인'].includes(row.name)).reduce((sum,row)=>sum+row.count,0),
    dailyTraffic:traffic?.dailyEvents ?? null, trafficStatus:traffic?.status ?? null, trafficPeriod:visits.period,
    openedYear:korean.filter(r=>r.openedOn?.startsWith(input.snapshotDate.slice(0,4))).length,
    closureCount:directory?directory.closedFacilities.filter(r=>r.kind==='koreanClinic').length:null, rosterReviewed:!newer,
    nearby};
});
process.stdout.write(JSON.stringify(rows));

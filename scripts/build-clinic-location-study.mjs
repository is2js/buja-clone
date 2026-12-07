import {execFileSync} from 'node:child_process';
import {readFile, rename, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {currentClinicFacilities, siteClinicDirectory} from '../src/clinic-lifecycle.js';
import {getApartmentCatchment} from '../src/apartment-catchment.js';
import {providerStaffing} from '../src/clinic-staffing.js';
import {distanceMeters} from '../src/walking.js';

const root = new URL('../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const [guide, apartments, ridership, rosters, gyeonggiLicences, seoulLicences] = await Promise.all([
  read('src/opening-guide-data.json'), read('public/data/real/apartments/catchment.json'),
  read('src/opening-guide/station-traffic.json'), read('src/opening-guide/clinic-roster-checks.json'),
  read('src/opening-guide/clinic-license-events.json'), read('src/opening-guide/seoul-clinic-events.json'),
]);
const source = id => guide.sources.find(s => s.id === id);
const snapshotAsOf = source('hira').asOf;
const anchorRadiusM = 1500, housingRadiusM = 500, competitionRadiusM = 500, shopRadiusM = 250;
const allSites = [...guide.sites, ...guide.comparisonSites];
// The guide keeps Shinbundang stations in operating order, from Gwanggyo to Sinsa.
const sites = [
  ...allSites.filter(s => s.lines.includes('신분당선')),
  ...allSites.filter(s => s.lines.includes('수인분당선') && !s.lines.includes('신분당선')).sort((a,b)=>b.coordinate[1]-a.coordinate[1]),
  ...allSites.filter(s => s.id==='daejang'),
];
if (!sites.some(s=>s.id==='daejang') || new Set(sites.map(s=>s.id)).size!==sites.length) throw Error('조사 기준점을 확인하세요.');
const memberRows = new Map();
for (const site of sites) {
  for (const row of siteClinicDirectory(site, snapshotAsOf, anchorRadiusM).listedFacilities) {
    if (row.kind === 'koreanClinic' && !row.closedOn) memberRows.set(row.id,row);
  }
}
const anchors = sites.map(s => ({
  id:s.id, name:s.name, anchorName:s.anchorName, coordinate:s.coordinate, lines:s.lines, type:s.anchorType,
  dailyTraffic:ridership.sites[s.id]?.dailyEvents ?? null, trafficPeriod:ridership.period,
}));
const request = {
  anchors:anchors.map(({id,name,coordinate})=>({id,name,coordinate})),
  clinics:[...memberRows.values()].map(({id,coordinate})=>({id,coordinate})),
  snapshotAsOf, shopDate:source('shops').asOf, shopRadiusM,
};
const raw = JSON.parse(execFileSync(process.env.PYTHON || 'python', [
  fileURLToPath(new URL('scripts/read-clinic-location-context.py',root)), ...process.argv.slice(2),
], {cwd:fileURLToPath(root), input:JSON.stringify(request), encoding:'utf8', maxBuffer:64*1024*1024}));
const rawById = new Map(raw.providers.map(row=>[row.id,row]));
const active = currentClinicFacilities(raw.providers,snapshotAsOf).filter(r=>!r.closedOn);
const walks = Object.fromEntries(await Promise.all(sites.map(async s => [s.id,await read('src/opening-guide/field-walks/'+s.id+'.json')])));
for (const site of sites) {
  const walk = walks[site.id], traffic = ridership.sites[site.id];
  if (walk.site!==site.id || distanceMeters(walk.starts[0].coordinate, site.coordinate)>1 ||
      (traffic?.coordinate && distanceMeters(traffic.coordinate, site.coordinate)>1)) {
    throw Error('교통 자료의 기준 좌표를 다시 대조하세요: '+site.name);
  }
}
const usedHousing = new Set();
const outsideClinics = new Map();
const clinics = [];
for (const row of memberRows.values()) {
  if (!active.some(r=>r.id===row.id)) throw Error('후보지와 인접기관 명부 간 운영상태 불일치: '+row.name);
  const memberships = [];
  for (const site of sites) {
    const meters = distanceMeters(site.coordinate,row.coordinate);
    if (meters > anchorRadiusM) continue;
    const dataset = walks[site.id];
    const route = dataset.facilities[row.coordinate.join(',')];
    // Ceiling keeps 1000.4m outside the 1km filter; display is an upper bound to ~1m.
    const walk = Number.isFinite(route?.meters) ? {
      meters:route.meters, minutes:Math.max(1,Math.ceil(route.meters/4000*60)), uphill:route.uphill ?? null,
      from:dataset.starts[route.origin].label,
    } : null;
    memberships.push({id:site.id,meters:Math.ceil(meters),walk});
  }
  memberships.sort((a,b)=>a.meters-b.meters || a.id.localeCompare(b.id));
  const housing = getApartmentCatchment(apartments,row.coordinate,housingRadiusM);
  for (const apt of housing.complexes) usedHousing.add(apt.sourceKey);
  const neighbors = active.filter(r=>r.id !== row.id && distanceMeters(r.coordinate,row.coordinate)<=competitionRadiusM);
  for (const {kind,id,name,coordinate,openedOn} of neighbors) {
    if (kind==='koreanClinic' && !memberRows.has(id) && !outsideClinics.has(id)) {
      outsideClinics.set(id,{id,name,coordinate,openedOn:openedOn ?? null});
    }
  }
  const western = neighbors.filter(r=>r.kind==='clinic');
  const retail = raw.shops[row.id];
  const staffing = providerStaffing(row);
  if (staffing && staffing.asOf!==snapshotAsOf) throw Error('의료기관 명부와 신고 인력의 기준 분기가 다릅니다.');
  const roster = row.roster;
  clinics.push({
    id:row.id, name:row.name, coordinate:row.coordinate, openedOn:row.openedOn ?? null,
    dateKind:row.supplemental?.dateKind==='permit'?'인허가일':'개설일',
    address:roster?.address || row.address || rawById.get(row.id)?.address || null,
    doctorCount:staffing?.rows.find(r=>r.label==='한의사')?.count ?? null, anchors:memberships,
    housing:{households:housing.households, complexes:housing.complexes.length, missingCount:housing.missingCount},
    competition:{korean:neighbors.filter(r=>r.kind==='koreanClinic').length, western:western.filter(r=>r.painOrOrtho).length,
      missingDepartments:western.filter(r=>!r.hasDepartments).length},
    shops:{...retail, daily:retail.retail+retail.education+retail.services},
    sourceLabel:roster?.sourceLabel || row.supplemental?.sourceLabel || source('hira').label,
    sourceUrl:roster?.sourceUrl || row.supplemental?.sourceUrl || source('hira').url,
    rosterCheckedOn:roster?.checkedOn || null,
    openingSourceUrl:row.supplemental?.sourceUrl || (row.openedOn && !row.rosterOnly ? source('hira').url : null),
  });
}
clinics.sort((a,b)=>a.name.localeCompare(b.name,'ko') || a.id.localeCompare(b.id));
const compactSource = ({id,label,asOf,url})=>({id,label,asOf,url});
const housingSources = [...usedHousing].flatMap(key=>{
  const source = apartments.sources[key];
  return [{id:'housing-'+key,label:source.label,asOf:source.asOf,url:source.url},
    ...(source.pointUrl?[{id:'point-'+key,label:'주택단지 놀이시설 위치 교차 대조',asOf:source.pointCollectedAt,url:source.pointUrl}]:[])];
});
const routeDays = [...new Set(Object.values(walks).map(r=>r.sourceDate.split('T')[0]))].sort();
const demDays = [...new Set(Object.values(walks).map(r=>r.demChecked))].sort();
const sources = [
  ...['hira','shops','metro','bus'].map(id=>compactSource(source(id))), ...housingSources,
  {id:'nhis',label:'국민건강보험공단 병(의)원 찾기',asOf:rosters.checkedOn,url:'https://www.nhis.or.kr/nhis/healthin/retrieveMdcAdminSknsClinic.do'},
  ...Object.entries(rosters.boards).map(([id,s])=>({id, ...s, asOf:rosters.checkedOn})),
  ...[...gyeonggiLicences.coverage,...seoulLicences.coverage].map((s,i)=>({id:'licence-'+i,label:s.sourceLabel,asOf:s.through,url:s.sourceUrl})),
  {id:'walk',label:'OpenStreetMap 기여자 · Geofabrik 대한민국 도보망 (ODbL)',asOf:routeDays.join(' / '),url:'https://download.geofabrik.de/asia/south-korea.html'},
  {id:'elevation',label:'Terrain Tiles · Mapzen/USGS 고도 조회',asOf:demDays.join(' / '),url:'https://registry.opendata.aws/terrain-tiles/'},
  ...ridership.sources.map(s=>({id:s.id,label:s.label,asOf:ridership.period,url:s.url})),
];
const coverage = {snapshotAsOf, rosterCheckedOn:rosters.checkedOn, housingRadiusM, competitionRadiusM, shopRadiusM, anchorRadiusM,
  notes:[
    '기준점 직선 반경 안에 좌표가 확인된 한의원을 기관 식별자로 합쳤습니다. 여러 역에서 같은 기관이 보일 수 있습니다.',
    '개설일은 분기 신고 또는 보완 인허가 회차 기준입니다. 현재 명부로 개원 당시 환경이나 원장의 의도를 확인할 수 없습니다.',
    '기관 주변 500m의 배후는 위치·세대가 확인된 아파트만 부분 합산합니다. 같은 단지를 여러 한의원이 공유할 수 있습니다.',
    '동종 기관은 자기 자신을 빼고, 조사 기준점 경계 밖 경쟁 기관도 셉니다. 의원은 정형외과·마취통증의학과 중 한 과목 이상 신고한 기관입니다.',
    '생활업소는 소매·교육·수리/개인 대분류 합계입니다. 등록 업소 밀집도에는 실제 유동, 소비, 환자 수가 포함되지 않습니다.',
    '역 이용량은 역 전체의 승하차 건수입니다. 도보 시간은 보행망 4km/h 추정이며 신호 대기·승강기·실내 이동은 제외합니다.',
  ]};
const output = new URL('src/clinic-location-study/study.json',root);
const pending = fileURLToPath(output)+'.tmp-'+process.pid;
const nearbyClinics = [...outsideClinics.values()].sort((a,b)=>a.id.localeCompare(b.id));
await writeFile(pending, JSON.stringify({anchors,clinics,nearbyClinics,sources,coverage})+'\n');
await rename(pending, fileURLToPath(output));
const membershipCount=clinics.reduce((n,c)=>n+c.anchors.length,0);
console.log(`${anchors.length}개 기준점 · ${clinics.length}개 고유 한의원 · ${membershipCount}개 반경 연결`);

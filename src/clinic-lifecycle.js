import {distanceMeters} from './walking.js';
import {dateInClinicReport} from './clinic-report-period.js';
import {directoryFacilities} from './clinic-directory-updates.js';
import seoul from './opening-guide/seoul-clinic-events.json' with {type:'json'};
import gyeonggi from './opening-guide/clinic-license-events.json' with {type:'json'};
import roster from './opening-guide/clinic-roster-checks.json' with {type:'json'};

const nhis = 'https://www.nhis.or.kr/nhis/healthin/retrieveMdcAdminDtlSknsClinicInq.do?ykiho=';
const normalized = text => (text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const key = row => row.kind + '/' + normalized(row.name);
const events = [seoul,gyeonggi].flatMap(source => source.events.map(row => {
  const bulk = source.coverage.find(s=>s.sourceUrl===row.supplemental.sourceUrl);
  return {...row,statusThrough:bulk?.through || row.supplemental.checkedOn};
}));
const inRange = (center, radius, row) => Array.isArray(row.coordinate) && distanceMeters(center,row.coordinate) <= radius;
function building(address) {
  const match = /([가-힣\d·.]+(?:로|길))\s*(\d+(?:-\d+)?)(?=[\s,(]|$)/u.exec(address || '');
  return match ? match[1]+' '+match[2] : '';
}

function rosterProof(entry, row) {
  if (!entry) return null;
  const board = roster.boards[entry.board];
  if (!entry.providerId && !board) return null;
  let boardUrl=board?.url;
  if (entry.board==='seongnam' || entry.board?.startsWith('yongin-')) {
    const url=new URL(boardUrl);
    if (entry.board==='seongnam') {
      url.searchParams.set('searchKey','title');
      url.searchParams.set('searchText',row.name);
    } else {
      url.searchParams.set('q_mdlcnstKndCode',row.kind==='koreanClinic'?'3':'1');
      url.searchParams.set('q_searchKey','1001');
      url.searchParams.set('q_searchVal',row.name);
    }
    boardUrl=url.href;
  }
  return {
    checkedOn:roster.checkedOn,
    address:entry.address,
    phone:entry.phone,
    sourceLabel:entry.providerId ? '국민건강보험공단 기관 상세' : board.label,
    sourceUrl:entry.providerId ? nhis + encodeURIComponent(entry.providerId) : boardUrl,
    boardLabel:entry.providerId ? board?.label : undefined,
    boardUrl:entry.providerId ? boardUrl : undefined,
  };
}

function registryMatch(row, candidates, closing) {
  const nearby = candidates.filter(other => {
    if (row.openedOn && other.openedOn && row.openedOn !== other.openedOn) return false;
    if (closing && !(row.openedOn && other.openedOn)) return false;
    const sameBuilding = building(row.address) && building(row.address) === building(other.address);
    const limit = sameBuilding || (row.openedOn && other.openedOn) ? 120 : 40;
    return distanceMeters(row.coordinate,other.coordinate) <= limit;
  });
  return nearby.length === 1 ? nearby[0] : null;
}

// Keep a licence history at its address even when a later registration operates in the same building.
export function reconcileClinicRows(snapshotRows, snapshotAsOf, licences, officialAdditions, checkedOn, proofFor) {
  const listed = new Map(), names = new Map();
  function put(row) {
    listed.set(row.id,row);
    const k = key(row);
    if (!names.has(k)) names.set(k,new Map());
    names.get(k).set(row.id,row);
  }
  for (const row of snapshotRows) {
    const proof = checkedOn >= snapshotAsOf ? proofFor(row.id,row) : null;
    put(proof ? {...row,roster:proof} : row);
  }
  function matchFor(row, closing) {
    const exact = listed.get(row.matchedId) || listed.get(row.id);
    if (exact && !(closing && row.openedOn && exact.openedOn && row.openedOn!==exact.openedOn)) return exact;
    return registryMatch(row,[...(names.get(key(row))?.values() || [])],closing);
  }
  for (const row of licences.filter(row=>!row.closedOn)) {
    if (!snapshotAsOf || !row.openedOn || row.openedOn <= snapshotAsOf || matchFor(row,false)) continue;
    put(row);
  }
  if (snapshotAsOf && checkedOn >= snapshotAsOf) {
    for (const row of officialAdditions) {
      if (row.replacesId) {
        const previous=listed.get(row.replacesId);
        if (previous) names.get(key(previous)).delete(previous.id);
        // Use the verified current name and location and keep the quarterly institution ID.
        const updated={...previous,...row,id:row.replacesId,rosterOnly:false,openedOn:row.openedOn || previous?.openedOn};
        delete updated.meters;
        put(updated);
        continue;
      }
      const match = matchFor(row,false);
      if (match) put({...match,roster:row.roster});
      else put(row);
    }
  }
  for (const row of licences.filter(row=>row.closedOn)) {
    const match = matchFor(row,true);
    // A directory may keep listing a facility after its exact licence has closed.
    // A newer dated licence return is stronger evidence than the date a directory was viewed.
    if (match && (row.statusThrough || row.closedOn) >= snapshotAsOf) {
      listed.delete(match.id);
      names.get(key(match)).delete(match.id);
    }
  }
  return [...listed.values()];
}

const officialAdditions = roster.additions.map(row=>({...row,rosterOnly:true,roster:rosterProof(row,row)}));
const proofCache = new Map();
function proofFor(id,row) {
  if (!proofCache.has(id)) proofCache.set(id,rosterProof(roster.byId[id],row));
  return proofCache.get(id);
}
function activeRows(snapshotRows, asOf, licences, additions) {
  return reconcileClinicRows(snapshotRows,asOf,licences,additions,roster.checkedOn,proofFor);
}

export function currentClinicFacilities(snapshotRows, asOf) {
  return activeRows(directoryFacilities(snapshotRows,asOf),asOf,events,officialAdditions);
}

export function siteClinicDirectory(site, asOf, radius) {
  const near = row => inRange(site.coordinate,radius,row);
  const licences = events.filter(near);
  const originals = directoryFacilities(site.nearby,asOf);
  const listed = activeRows(originals,asOf,licences,officialAdditions);
  const measured = rows => rows.map(row => {
    const exactMeters=distanceMeters(site.coordinate,row.coordinate);
    return {...row,exactMeters,meters:Math.round(exactMeters)};
  }).filter(row=>row.exactMeters<=radius)
    .sort((a,b)=>a.meters-b.meters || a.name.localeCompare(b.name,'ko'));
  const localSource = site.area.startsWith('서울') ? seoul : gyeonggi;
  const coverage = localSource.coverage;
  const individualCheck = localSource.events.filter(row=>!coverage.some(s=>s.sourceUrl===row.supplemental.sourceUrl))
    .map(row=>row.supplemental.checkedOn).filter(Boolean).sort().at(-1);
  const licenceObservedThrough = [...coverage.map(row=>row.through),individualCheck].filter(Boolean).sort().at(-1);
  return {
    listedFacilities:measured(listed),
    closedFacilities:measured(licences.filter(row=>dateInClinicReport(row.closedOn))),
    licenceObservedThrough,
    closureCoverage:coverage.map(row=>row.sourceLabel+' '+row.through+' 기준').join(' · ') +
      (individualCheck ? ' · 개별 근거 최근 확인 '+individualCheck+'. ' : '. ') +
      '0곳은 이 반경에서 위치와 폐업일을 확인한 기록이 없다는 뜻입니다.',
  };
}

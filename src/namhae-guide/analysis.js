// Rank like administrative units. The radius around county hall has its own, independent denominator.
const compareName = (a,b) => a.name.localeCompare(b.name,'ko');
export const officeRadii = [500, 1000, 1500];

export function buildAreas(geo, market, medical) {
  return geo.regions.map(town => {
    const roster = medical.facilities.filter(row => row.town === town.name);
    const missingRi = roster.filter(row => !town.ris.some(item => item.name === row.ri));
    const villages = town.ris.map(ri => {
      const rows = roster.filter(row => row.ri === ri.name);
      const unknown = missingRi.filter(row => !row.riCandidates?.length || row.riCandidates.includes(ri.name));
      return {...ri, ...market.villages[ri.code], townCode:town.code, rows, unknown};
    });
    return {...town, ...market.towns[town.code], rows:roster,
      unknown:medical.facilities.filter(row => !geo.regions.some(item => item.name === row.town)), villages};
  });
}

export function rankAreas(areas, kind) {
  const maxPeople = Math.max(0,...areas.map(a => a.population ?? 0));
  const maxShops = Math.max(0,...areas.map(a => a.shops ?? 0));
  const ranked = areas.map(area => {
    const competitors = area.rows.filter(row => row.kind === kind).length;
    const hasUnknown = area.unknown.some(row => row.kind === kind);
    const {population,shops} = area;
    const eligible = Number.isFinite(population) && population > 0 && Number.isFinite(shops) && !hasUnknown;
    const parts = eligible ? [
      45 * Math.sqrt(population / maxPeople),
      maxShops ? 35 * Math.sqrt(shops / maxShops) : 0,
      20 * population / (population + 1000 * (1 + competitors)),
    ] : null;
    const score = parts ? Math.round(parts.reduce((a,b) => a+b,0)) : null;
    return {area, competitors, parts, score, hasUnknown, rank:null};
  }).sort((a,b) => (b.score ?? -1) - (a.score ?? -1) || compareName(a.area,b.area));
  for (const [i,item] of ranked.entries()) {
    if (item.score !== null) item.rank = i && item.score === ranked[i-1].score ? ranked[i-1].rank : i+1;
    item.tied = item.score !== null && (ranked[i-1]?.score === item.score || ranked[i+1]?.score === item.score);
  }
  return ranked;
}

export function interpretation(area, ranking, kind) {
  const item = ranking.find(r => r.area.code === area.code);
  if (!item || item.score == null) return '이 지역은 점수 산정에 필요한 자료가 부족합니다. 확인된 주민·상권 수치와 주변 의료기관 목록부터 살펴보세요.';
  const clinic = kind === 'koreanClinic' ? '한의원' : '정형·통증 신고 의원';
  const prominent = item.parts[0]/45 >= item.parts[1]/35;
  const demand = prominent ? '등록 주민 규모가 이 지역의 우선순위를 뒷받침합니다. 아침과 오후에 주거지에서 후보 호실까지 직접 걸어 보세요.'
    : '등록 업소가 상대적으로 모여 있습니다. 평일 장보기 동선이 호실 앞을 지나는지, 주말 방문에만 의존하는지 나눠 확인하세요.';
  const competition = item.competitors ? '같은 구역의 '+clinic+' '+item.competitors+'곳과 진료시간·주차·보행 동선을 비교하세요.'
    : '구역 안에 등록된 '+clinic+'이 없습니다. 이웃 읍·면이나 리의 기관까지 차로 얼마나 걸리는지 먼저 확인하세요.';
  return demand+' '+competition;
}

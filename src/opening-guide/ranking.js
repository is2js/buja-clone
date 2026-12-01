const number = new Intl.NumberFormat('ko-KR');
const directWeight = 45;
const adjacentWeight = 15;
const housingWeight = 20;
const shopsWeight = 20;
const directReference = 4;
const adjacentReference = 6;
const householdReference = 20000;
const shopReference = 800;

export const rankingMethod = [
  '통증 외래 환자가 반복해서 찾아오기 좋은 호실을 먼저 답사하기 위한 100점 기준입니다. 같은 과목 공급 45점, 인접 진료 공급 15점, 법정동 배후 세대 20점, 반경 안 생활상권 20점을 배정했습니다. 기준값과 배점은 가이드의 판단이며 매출·개원 성공률에 맞춰 검증된 값은 아닙니다.',
  '공급 두 항목은 기관 수가 적을수록 높습니다. 한의원 모드에서는 한의원이 직접 비교 대상이고, 정형외과·마취통증의학과 중 하나 이상을 신고한 의원이 인접 비교 대상입니다. 의원 모드에서는 두 대상을 맞바꿉니다. 신고 과목만으로 실제 통증진료 비중과 진료 시간을 알 수 없어 현장에서 확인합니다.',
  '1km 원의 면적은 500m 원의 4배입니다. 1km 선택 시 공급과 업소 수의 기준값도 4배로 바꿔 같은 밀도로 비교합니다. 세대수는 두 반경 모두 같은 법정동 전체 값입니다. 직선 원에 포함돼도 실제로 건너갈 수 없는 도로·하천이 있을 수 있습니다.',
  '각 항목을 가장 가까운 정수로 반올림해 합산합니다. 하나라도 산출할 수 없으면 순위를 보류하고, 합계가 같으면 공동 순위입니다. 반경을 바꿨을 때 순서가 뒤집히는 곳은 두 반경 사이 생활권을 먼저 걸어 보세요.',
];

export const painFieldChecks = [
  {title:'통증 진료가 실제로 겹치는 기관', body:'인근 한의원 세 곳과 정형외과·마취통증의학과 신고 의원을 지도에서 골라 실제 주력 진료, 평일 마지막 접수, 토요일 운영을 확인하세요. 간판·공개 안내에 나온 내용을 날짜와 함께 기록하세요. 심평원에 등록된 개설일자를 확인하고, 같은 주소·같은 원장의 연속 운영 여부는 별도로 확인하세요.'},
  {title:'치료를 마치고 돌아가는 길', body:'단지 정문·정류장·승용차 하차 지점에서 후보 호실까지 왕복해 보세요. 보행이 불편할 때도 지날 수 있는 경사·문턱·엘리베이터, 진료 후 돌아가는 횡단보도 대기와 주차장 출차 시간을 기록하세요. 지상에서 보이는 간판이 어느 출입구로 연결되는지도 확인하세요.'},
  {title:'야간·토요일 재방문 가설', body:'평일 점심·퇴근 후·토요일에 같은 입구에서 15분씩 통행을 세고, 주거지와 역 중 어느 방향으로 이동하는지 적으세요. 평일 저녁과 토요일에도 주출입문·승강기·주차장·냉난방을 쓸 수 있는지 관리사무소에 확인하세요. 보행자 수를 환자 수로 환산하면 수요를 과대평가할 수 있습니다.'},
  {title:'베드 회전과 임대료의 한계', body:'전용면적 도면에 상담실·베드·탈의·보관 공간과 이동로를 넣어 보세요. 예정한 치료 방식에 맞춰 환기·세면·세탁·전력 공사 견적을 받으세요. 하루 사용 가능한 베드 시간의 합을 회당 점유시간으로 나눈 뒤 소독·정리·공실 시간을 빼고, 원장과 직원이 실제 운영할 수 있는 방문 수와 손익분기 방문 수를 대조하세요.'},
  {title:'순위를 뒤집을 매물 조건', body:'직선거리 순위가 높아도 보행 보조기로 접근하기 어렵거나 야간 진료를 운영할 수 없는 호실은 뒤로 미루세요. 보증금·관리비·주차 지원·원상복구와 공사 가능 여부를 서면으로 받아 비슷한 층과 전용면적의 다른 호실과 비교하세요. 계약 전 관할 보건소에 실제 평면도와 개설 조건을 확인하세요.'},
];

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function supplyPart({id, label, value, max, reference, radiusLabel, incomplete}) {
  const formula = `${max} × ${number.format(reference)} ÷ (${number.format(reference)} + 기관 수). ${number.format(reference)}곳이면 배점의 절반입니다.`;
  const raw = value === null ? '기관 수 미확인' : `${radiusLabel} 안 ${number.format(value)}곳`;
  return {
    id, label, value, max, formula,
    raw: incomplete ? raw + ' · 진료과목 연결 미확인' : raw,
    points: value === null || incomplete ? null : Math.round(max * reference / (reference + value)),
  };
}

function scalePart({id, label, value, max, reference, area, unit}) {
  return {
    id, label, value, max,
    raw: value === null ? '자료 없음' : `${area} ${number.format(value)}${unit}`,
    formula: `${max} × 실제 수 ÷ ${number.format(reference)}. ${number.format(reference)}${unit} 이상은 ${max}점입니다.`,
    points: value === null ? null : Math.round(max * Math.min(value / reference, 1)),
  };
}

function evaluate(site, practice, radius) {
  const ring = site.rings?.[radius];
  const areaFactor = (radius / 500) ** 2;
  const radiusLabel = radius === 500 ? '500m' : '1km';
  const korean = {name:'한의원', value:count(ring?.korean), incomplete:false};
  const western = {
    name:'정형·통증 신고 의원', value:count(ring?.musculoskeletal),
    incomplete:ring?.departmentUnknown !== 0,
  };
  const [direct, adjacent] = practice === 'korean' ? [korean, western] : [western, korean];
  const components = [
    supplyPart({id:'direct', label:'같은 진료 유형 · ' + direct.name, ...direct,
      max:directWeight, reference:areaFactor * directReference, radiusLabel}),
    supplyPart({id:'adjacent', label:'인접 진료 유형 · ' + adjacent.name, ...adjacent,
      max:adjacentWeight, reference:areaFactor * adjacentReference, radiusLabel}),
    scalePart({id:'housing', label:'법정동 배후 세대', value:count(site.region?.households),
      max:housingWeight, reference:householdReference, area:(site.region?.name || '법정동') + ' 전체', unit:'세대'}),
    scalePart({id:'shops', label:'주변 등록 업소', value:count(ring?.shops), max:shopsWeight,
      reference:areaFactor * shopReference, area:radiusLabel + ' 안', unit:'곳'}),
  ];
  const missing = components.filter(part => part.points === null).map(part => part.label);
  const score = missing.length ? null : components.reduce((sum, part) => sum + part.points, 0);
  return {siteId:site.id, siteName:site.name, score, rank:null, tied:false, components, missing};
}

export function rankOpeningSites(sites, practice = 'korean', radius = 500) {
  if (!['korean', 'western'].includes(practice) || ![500, 1000].includes(radius)) {
    throw new RangeError('지원하는 진료 유형과 500m 또는 1km 반경을 선택하세요.');
  }
  const rows = sites.map(site => evaluate(site, practice, radius));
  rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)
    || a.siteName.localeCompare(b.siteName, 'ko') || a.siteId.localeCompare(b.siteId));
  for (const [i, row] of rows.entries()) {
    if (row.score === null) break;
    const previous = rows[i - 1];
    if (previous?.score === row.score) {
      row.rank = previous.rank;
      previous.tied = row.tied = true;
    } else {
      row.rank = i + 1;
    }
  }
  return rows;
}

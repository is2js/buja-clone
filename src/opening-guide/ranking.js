import {housingText} from './candidate-housing.js';
import {trafficCoverage, trafficVolume} from './station-ridership.js';
import {defaultRadius, guideRadii, radiusLabel} from './radii.js';
import {clinicChangeReview} from './clinic-change-review.js';

const number = new Intl.NumberFormat('ko-KR');
const directWeight = 45;
const adjacentWeight = 15;
const housingWeight = 20;
const shopsWeight = 10;
const trafficWeight = 10;
const directReference = 4;
const adjacentReference = 6;
const householdReference = 3000;
const shopReference = 800;
const trafficReference = 50000;
const commonIds = new Set(['direct', 'adjacent', 'shops']);

export const rankingMethod = [
  '한의원 개설·폐업은 점수표에서 실사 참고로 표시합니다. 공급 점수에 경쟁 기관과 신고 인력이 이미 들어가며, 개설·폐업 이력의 수록 기간과 누락 범위는 지역마다 다릅니다.',
  '전체 후보 순위는 같은 진료 유형 공급 45점, 인접 유형 공급 15점, 주변 등록 업소 10점을 합친 70점 만점입니다. 역과 판교대장동 정류장에 같은 기준을 적용합니다. 배점과 기준값은 임장 비교를 위한 가정입니다.',
  '한의원 공급은 한의원 수와 심평원 신고 한의사 수의 평균으로 비교합니다. 한의원 한 곳에 한 명이 신고돼 있으면 1, 두 명이면 1.5로 셉니다. 인력 가중치는 입지를 비교하기 위해 정한 가정입니다. 실제 진료 요일과 교대 여부는 현장에서 확인하세요.',
  '한의원 모드의 인접 공급은 정형외과·마취통증의학과 중 하나 이상을 신고한 의원 수입니다. 의원 모드에서는 이 의원 수가 직접 공급, 한의원과 한의사 수가 인접 공급에 들어갑니다. 심평원 집계로 개별 의원의 통증진료 담당 인원과 진료시간을 구분하기 어렵습니다.',
  '반경 안에 대표 좌표가 있는 아파트의 등록 세대수를 합산합니다. 역세권 순위에서 세대수가 완전 집계되면 500m는 3,000세대, 1km는 12,000세대, 1.5km는 27,000세대에서 20점입니다. 의료기관과 등록 업소의 기준값도 500m 원의 면적에 비례해 각각 1배·4배·9배로 조정합니다.',
  '역별 하루 평균 승차·하차 건수는 세 반경에 같은 값을 적용하며 일평균 5만 건에서 10점입니다. 한 사람이 왕복하거나 환승하는 과정에서 여러 건이 기록될 수 있습니다. 출구에서 후보 호실까지 이어지는 통행은 직접 확인하세요.',
  '역세권 순위에서는 의료기관·업소에 역 승하차 10점과 아파트 20점을 더합니다. 다섯 항목이 완전한 역이 없으면 아파트를 제외한 80점 기준을 적용합니다. 정류장 후보는 전체 후보 순위에서 비교하고, 승하차가 일부만 집계된 역은 역세권 순위를 보류합니다.',
  '각 항목을 정수로 반올림해 더합니다. 같은 기준에서 동점이면 공동 순위입니다. 진료과목이나 신고 인력 등 선택한 순위에 필요한 자료가 빠지면 해당 후보의 순위를 보류합니다. 반경을 바꿨을 때 순서가 달라지는 곳은 두 반경 사이의 동선을 걸어 보세요.',
];

export const reportedRevenue = {
  label:'기관별 세무 신고매출 · 점수 미산정',
  note:'개별 기관의 신고매출은 공개 자료 없음으로 표시합니다. 납부세액에서 매출을 역산하거나 건강보험 청구액·상권 업종 추정매출을 대입하지 않습니다. 양수 후보의 매출은 운영자가 제공한 동일 기간의 신고 수입과 진료수입 자료로 확인하세요.',
  url:'https://law.go.kr/lsLinkCommonInfo.do?lsJoLnkSeq=1018488795',
  source:'국세기본법 제81조의13 과세정보 비밀 유지',
};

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

function supplyPart(id, supply, max, reference) {
  return {
    id, ...supply, max, label:(id==='direct' ? '같은 진료 유형 · ' : '인접 진료 유형 · ')+supply.name,
    formula:`${max} × ${number.format(reference)} ÷ (${number.format(reference)} + ${supply.measure}).`,
    points:supply.value === null ? null : Math.round(max * reference / (reference + supply.value)),
  };
}

function koreanSupply(site, radius, radiusLabel, clinics) {
  const staff=site.staffing?.[radius]?.korean;
  const known=count(staff?.known);
  const observed=count(staff?.practitioners);
  const sameDate=!site.staffing?.facilityAsOf || site.staffing.facilityAsOf===site.staffing.asOf;
  const matching=clinics!==null && staff?.facilities===clinics && sameDate;
  let people=null;
  if (!staff && clinics===0) people=0;
  if (matching && known===clinics && (clinics>0 || observed===0)) people=observed;
  const value=people!==null ? (clinics + people)/2 : null;
  const clinicText=clinics === null ? '기관 수 미확인' : `한의원 ${number.format(clinics)}곳`;
  let coverage=sameDate ? '신고 인력 집계 미확인' : '기관·인력 자료 기준일 불일치';
  if (matching && known!==null && known<clinics) {
    coverage=`인력 확인 ${known}/${clinics}곳`;
    if (known>0 && observed!==null) coverage+=` · 확인분 ${number.format(observed)}명`;
  }
  if (people!==null) coverage=`신고 한의사 ${number.format(people)}명`;
  return {
    name:'한의원', measure:'(한의원 수 + 신고 한의사 수) ÷ 2', value,
    raw:[radiusLabel+' 안 '+clinicText,coverage,value!==null && '공급 비교값 '+number.format(value),site.staffing?.asOf].filter(Boolean).join(' · '),
    sources:site.staffing?.sourceUrl ? [{id:'hira-staff',label:'심평원 병의원 인력 현황',url:site.staffing.sourceUrl}] : [],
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
  const area = radiusLabel(radius) + ' 안';
  const korean = koreanSupply(site,radius,radiusLabel(radius),count(ring?.korean));
  const westernCount = count(ring?.musculoskeletal);
  const western = {name:'정형·통증 신고 의원', measure:'신고 의원 수',
    value:ring?.departmentUnknown===0 ? westernCount : null,
    raw:(westernCount===null ? '기관 수 미확인' : area+' '+number.format(westernCount)+'곳') +
      (ring?.departmentUnknown===0 ? '' : ' · 진료과목 연결 미확인')};
  const [direct, adjacent] = practice === 'korean' ? [korean, western] : [western, korean];
  const housing = site.housing?.[radius];
  const housingPart = scalePart({id:'housing', label:'주변 아파트 세대', value:count(housing?.households),
    max:housingWeight, reference:areaFactor * householdReference, area, unit:'세대'});
  housingPart.raw = area + ' ' + housingText(housing);
  if (housing?.status !== 'available' || housing.missingCount > 0) {
    housingPart.observedPoints = housing?.status === 'partial' ? housingPart.points : null;
    housingPart.points = null;
  }
  const traffic = site.anchorType === 'bus' ? {status:'not-applicable'} : site.traffic;
  const daily = traffic?.dailyEvents;
  const observedTraffic = Number.isFinite(daily) && daily >= 0
    ? Math.round(trafficWeight * Math.min(daily / trafficReference, 1)) : null;
  const trafficPart = {
    id:'traffic', label:'역세권 유동 · 역 승하차', value:observedTraffic == null ? null : daily,
    max:trafficWeight, points:traffic?.status === 'available' ? observedTraffic : null,
    applicable:traffic?.status !== 'not-applicable',
    observedPoints:traffic?.status === 'partial' ? observedTraffic : null,
    raw:[trafficVolume(traffic),trafficCoverage(traffic)].filter(Boolean).join(' · '),
    formula:traffic?.status==='not-applicable' ? '' : `${trafficWeight} × 일평균 승하차 ÷ ${number.format(trafficReference)}를 반올림합니다 (최대 ${trafficWeight}점). 500m·1km·1.5km 공통입니다.`,
    sources:traffic?.sources || [],
  };
  const components = [
    supplyPart('direct',direct,directWeight,areaFactor * directReference),
    supplyPart('adjacent',adjacent,adjacentWeight,areaFactor * adjacentReference),
    housingPart,
    scalePart({id:'shops', label:'주변 등록 업소', value:count(ring?.shops), max:shopsWeight,
      reference:areaFactor * shopReference, area, unit:'곳'}),
    trafficPart,
  ];
  const score = components.every(part => part.points != null) ? components.reduce((sum, part) => sum + part.points, 0) : null;
  const common = components.filter(part => commonIds.has(part.id));
  const medicalAndShops = common.every(part => part.points != null)
    ? common.reduce((sum, part) => sum + part.points, 0) : null;
  const withTraffic = medicalAndShops != null && trafficPart.points != null ? medicalAndShops + trafficPart.points : null;
  const observed = components.map(part => part.points ?? part.observedPoints);
  const lowerBoundScore = score == null && observed.every(Number.isFinite) ? observed.reduce((a,b)=>a+b,0) : null;
  return {siteId:site.id, siteName:site.name, radius, score, maxScore:100, lowerBoundScore, medicalAndShops, withTraffic,
    rank:null, tied:false, components};
}

export function rankLabel(row) {
  if (row?.basis==='station' && row.components?.some(part=>part.applicable===false)) return '역세권 대상 외';
  if (row?.rank == null) return '순위 보류';
  return (row.maxScore === 80 ? '참고 ' : '') + (row.tied ? '공동 ' : '') + row.rank + '위';
}

export function scoreLabel(row) {
  return row?.score == null ? '미산정' : row.score + ' / ' + (row.maxScore ?? 100);
}

export function partLabel(part) {
  if (part.applicable === false) return '적용 외';
  const prefix = part.included === false ? '참고 · ' : '';
  if (part.points != null) return prefix + part.points + ' / ' + part.max + '점';
  if (part.observedPoints != null) return prefix + '확인분 ' + part.observedPoints + ' / ' + part.max + '점';
  return part.included === false ? '참고 자료 없음' : '산정 보류';
}

export function rankOpeningEvidence(sites, practice = 'korean', radius = defaultRadius, basis = 'integrated') {
  if (!['korean', 'western'].includes(practice) || !guideRadii.includes(radius) || !['integrated','station'].includes(basis)) {
    throw new RangeError('지원하는 진료 유형, 반경과 순위 기준을 선택하세요.');
  }
  const rows = sites.map(site => evaluate(site, practice, radius));
  const useHousing = basis === 'station' && rows.some(row => row.score != null);
  for (const row of rows) {
    row.basis = basis;
    for (const part of row.components) {
      part.included = commonIds.has(part.id) || (part.id === 'traffic' && basis === 'station') || (part.id === 'housing' && useHousing);
    }
    const required = row.components.filter(part => part.included);
    row.missing = required.filter(part => part.points == null).map(part => part.label);
    row.maxScore = required.reduce((sum,part) => sum + part.max, 0);
    row.score = row.missing.length ? null : required.reduce((sum,part) => sum + part.points, 0);
  }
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

export function rankOpeningSites(sites, practice = 'korean', radius = defaultRadius, basis = 'integrated') {
  const byId = new Map(sites.map(site => [site.id,site]));
  return rankOpeningEvidence(sites,practice,radius,basis).map(row => ({
    ...row,clinicChanges:clinicChangeReview(byId.get(row.siteId),practice,radius),
  }));
}

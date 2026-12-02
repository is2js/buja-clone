import {housingText} from './candidate-housing.js';
import {radiusLabel} from './radii.js';

const number = new Intl.NumberFormat('ko-KR');
const percent = new Intl.NumberFormat('ko-KR',{style:'percent',maximumFractionDigits:1});
const isCount = value => Number.isSafeInteger(value) && value >= 0;

function residentProfile(region,date) {
  const area = region?.name ? '법정동 '+region.name+' 전체' : '법정동 전체';
  const {population,age65Plus} = region || {};
  if (!isCount(population) || !isCount(age65Plus) || population === 0 || age65Plus > population) {
    return area+'의 65세 이상 주민 비율은 미확인입니다.';
  }
  return area+' 등록주민 '+number.format(population)+'명 중 65세 이상은 '+
    number.format(age65Plus)+'명('+percent.format(age65Plus/population)+', '+(date || '기준일 미상')+')입니다.';
}

function competitionSummary(site,practice,radius,area,nearby) {
  const korean = practice === 'korean';
  const ring = site.rings?.[radius];
  const count = korean ? ring?.korean : ring?.musculoskeletal;
  const label = korean ? '한의원' : '정형·통증 신고 의원';
  const incomplete = !korean && ring?.departmentUnknown !== 0;
  const total = isCount(count) ? (incomplete ? '확인분 ' : '')+number.format(count)+'곳' : '기관 수 미확인';
  const summary = area+' 안 '+label+' '+total;
  const competitor = nearby?.find(row => row.name &&
    (korean ? row.kind==='koreanClinic' : row.kind==='clinic' && (row.orthopedics || row.pain)));
  return [summary,incomplete && '진료과목 연결 미확인',
    competitor && competitor.name+' 직선 '+number.format(competitor.meters)+'m'].filter(Boolean).join(' · ');
}

function hospitalComparison(nearby,practice) {
  const korean=practice==='korean';
  const label=korean ? '한방병원' : '의과 병원급(요양병원 등 포함)';
  if (!nearby) return '반경 내 '+label+' 위치는 미확인입니다.';
  const hospitals=nearby.filter(row=>row.kind===(korean?'koreanHospital':'hospital'));
  const names=hospitals.length===1 && hospitals[0].name ? ' ('+hospitals[0].name+')' : '';
  return '반경 내 '+label+' 좌표 확인분은 '+number.format(hospitals.length)+'곳'+names+'입니다.';
}

export function practicalChecks(site,practice,radius,dates={}) {
  const area = radiusLabel(radius);
  const housing = site.housing?.[radius];
  const start = site.anchorType==='bus' ? site.anchorName || '정류장' : (site.name || '역')+' 출구';
  const directory = site.listedFacilities ?? site.nearby;
  const nearby = Array.isArray(directory) ? directory.filter(row=>!row.closedOn &&
    Number.isFinite(row.meters) && row.meters>=0 && (row.exactMeters ?? row.meters)<=radius) : null;
  return [
    {
      id:'demand',title:'배후 수요와 시간대',
      summary:area+' 반경 아파트 '+housingText(housing)+(housing?.asOf?' · '+housing.asOf:''),
      body:residentProfile(site.region,dates['pop-legal'])+
        ' 주거·직장 쪽에서 후보 상가로 들어오는 흐름을 평일 점심·퇴근 후와 토요일의 같은 길에서 비교하세요.',
      target:'market-context',action:'배후세대·상권 보기',
    },
    {
      id:'competition',title:'실제로 진료가 겹치는 기관',
      summary:competitionSummary(site,practice,radius,area,nearby),
      body:hospitalComparison(nearby,practice)+' 실제 통증 외래 운영과 평일·토요일 접수시간을 비교하고, 최근 개설·이전·폐업은 관할 인허가 이력에서 따로 확인하세요.',
      target:'nearby-institutions',action:'주변 병·의원 보기',
    },
    {
      id:'access',title:'환자가 다시 찾아올 수 있는 동선',
      summary:start+' → 후보 호실 · 실제 왕복 시간 현장 확인',
      body:'출입구부터 진료층까지 왕복하며 횡단 대기, 단차, 승강기 대기를 재세요. 보호자가 차를 세울 곳과 환자 주차시간·요금도 확인하세요.',
      target:'first-walk-route',action:'첫 답사 경로 보기',
    },
    {
      id:'cost',title:'월 고정비와 손익분기 방문 수',
      summary:'호실 견적 기준 하루 필요 방문 수 · 실제 진료 가능 횟수',
      body:'월세·관리비·인건비·리스료를 넣어 필요한 하루 방문 수를 구하고, 베드와 인력이 실제 소화할 방문 수와 비교하세요. 보증금·공사비 지급 후 남는 자금으로 초기 적자를 얼마나 감당할지도 계산하세요.',
      target:'lease-break-even',action:'손익분기 계산하기',
    },
    {
      id:'lease',title:'개설할 호실의 용도와 계약 조건',
      summary:'층·호별 건축물대장 · 권리관계 · 임대인 공사 동의',
      body:'해당 층·호의 대장과 평면도를 관할 건축부서·보건소에 제시해 개설 요건을 확인하세요. 등기사항증명서의 소유자·담보권과 계약 상대방을 대조하고 공사·원상복구 조건을 서면으로 받으세요.',
      target:'site-premises',action:'건물 용도·중개사 보기',
    },
  ];
}

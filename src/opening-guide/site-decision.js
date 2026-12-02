// A desk review uses the same selected station, radius and ranking rows as the guide.
// A station's jurisdiction is a starting point; a candidate unit may lie across a boundary.
import {housingText, housingCoverage} from './candidate-housing.js';
import {rankLabel, scoreLabel} from './ranking.js';
import {trafficVolume} from './station-ridership.js';
import {guideRadii,radiusLabel} from './radii.js';
const localOffices = {
  '41117': {label:'수원시 영통구보건소 보건행정과', url:'https://health.suwon.go.kr/departments_04.asp?page_code=sub01010204&part=37401060000'},
  '41465': {label:'용인시 수지구보건소 개설신고 안내', url:'https://www.yongin.go.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1036&q_bbscttSn=20220929171909403'},
  '41135': {label:'성남시 분당구보건소 조직·업무 안내', url:'https://www.seongnam.go.kr/health/ht010402'},
  '11650': {label:'서울 서초구 의원 개설신고 안내', url:'https://www.seocho.go.kr/site/seocho/ex/civilManual/CivilManualFView.do?caIdx=CA00000889'},
  '11680': {label:'서울 강남구 의원 개설신고 안내', url:'https://www.gangnam.go.kr/board/B_000060/3268/view.do?mid=ID03_0'},
};

const filing = {label:'의료법 시행규칙 제25조 · 의원급 개설신고', url:'https://law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1032323837'};
const koreanInfection = {label:'질병관리청 · 한의의료기관 감염관리 표준 매뉴얼', url:'https://www.kdca.go.kr/kdca/2861/subview.do?enc=Zm5jdDF8QEB8JTJGYmJzJTJGa2RjYSUyRjU1JTJGMjI4Mjk3JTJGYXJ0Y2xWaWV3LmRvJTNG'};
const westernImaging = {label:'서초구보건소 · 진단용 방사선 발생장치 등 신고 안내', url:'https://www.seocho.go.kr/site/sh/06/10601020000002015070903.jsp'};

function preparationChecks(korean) {
  return [
    {
      stage:'계약 전', title:'개설 종별과 호실의 시설 조건',
      body:'개설자·기관 종별, 도로명주소·층·호수, 건축물대장과 평면도를 관할 보건소에 제시하세요. 건물 용도, 피난·소방, 장애인 편의시설, 입원실 설치 여부에 따른 조건과 공사 전 확인 순서를 보건소·건축부서와 맞추세요. 의원·한의원은 개설신고, 병원·한방병원은 별도 허가 절차를 따릅니다.',
      source:filing,
    },
    {
      stage:'계약 전', title:'임대 권리와 공사 특약',
      body:'등기사항증명서에서 소유자·선순위 권리를 대조한 뒤 보증금·월세·관리비·권리금·렌트프리·원상복구를 각각 적으세요. 주차 지원, 간판 위치, 배기·전력 증설, 인허가가 어려울 때의 계약 해제와 비용 부담을 서면으로 협의하세요.',
      source:{label:'법무부 · 상가건물 임대차 표준계약서',url:'https://www.moj.go.kr/moj/316/subview.do'},
    },
    {
      stage:'계약 전', title:'양수 매물의 신고 수입과 실제 입금',
      body:'기존 기관을 인수할 때는 양도인 동의를 얻어 동일 사업장·과세기간의 수입금액증명과 의료업자 수입금액검토표를 세무대리인과 대조하세요. 건강보험 본인부담·공단부담, 비급여, 자동차보험의 진료 시점과 정산 시점을 맞추고 환불·일회성 장비 처분을 분리하세요. 중개인의 월매출 설명과 차이가 나면 권리금 협의 전에 이유를 확인하세요.',
      source:{label:'정부24 · 면세사업자 수입금액증명 발급 자격',url:'https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=12100000329'},
    },
    {
      stage:'계약 전', title:'선행 임대차와 보증금 회수',
      body:'계약 예정 호실·층과 도면, 등기의 담보권, 기존 임차인의 점유 범위를 대조하세요. 적용 요건을 확인한 뒤 임대인 동의를 받아 관할 세무서에 확정일자·차임·보증금 등 임대차 정보 제공을 요청할 수 있습니다. 선순위 부담과 보증금 회수 가능성을 확인한 뒤 계약금 지급 여부를 정하세요.',
      source:{label:'상가건물 임대차보호법 제4조 · 임대차정보 제공',url:'https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1027299719'},
    },
    {
      stage:'계약 전', title:'기존 의원의 장비·운영 인계',
      body:'양수 제안에는 장비별 소유·리스 잔액, 이전·철거 부담, 유지보수 계약과 EMR 사용권을 나눠 적으세요. 직원의 인계 의사와 미지급 비용도 확인하세요. 휴·폐업이 수반되면 진료기록의 보관·이관 절차는 관할 보건소와 따로 정하고, 실사 단계에서는 환자를 식별할 수 없는 집계로 매출을 대조하세요.',
      source:{label:'의료법 제40조의2 · 휴·폐업 진료기록 보관·이관',url:'https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1031170389'},
    },
    {
      stage:'계약 전', title:'손익분기 방문과 개원 초기 현금',
      body:'전용면적·층이 비슷한 호실 세 곳의 견적을 받으세요. 진료 1회 수입에서 재료 등 변동비를 뺀 금액으로 월 고정비를 나누고, 월 진료일로 나눠 하루 필요 방문 수를 구하세요. 베드·원장·직원의 처리 가능 건수와 비교하고, 보증금·공사·급여·대출 상환을 포함한 현금 잔액도 월별로 확인하세요.',
      source:{label:'소상공인시장진흥공단 · 손익과 고정·변동비 계산',url:'https://edu.sbiz.or.kr/edu/online/onlineEduForm.do?cseqno=74'},
    },
    {
      stage:'공사·채용 전', title:korean?'침구·추나 등 계획한 치료의 공간과 동선':'영상·물리치료 등 계획한 진료의 시설과 장비',
      body:korean?'침구 치료 베드 주변 이동과 환자 탈의·차폐, 세면·손위생, 사용 물품 회수·세탁을 도면에 표시하세요. 뜸·탕전을 계획한다면 환기와 배기가 가능한지, 원외탕전실을 공동 이용하려면 어떤 신고 자료가 필요한지 관할에 확인하세요.':'촬영장비를 설치할 때는 차폐·전력·반입 경로와 방사선 장치 검사·신고를 견적과 일정에 넣으세요. 시행할 치료에 맞는 인력·시설·복도 폭과 장비 점검·고장 시 대안을 확인하세요.',
      source:korean?koreanInfection:westernImaging,
    },
    {
      stage:'공사·채용 전', title:'야간·토요일 인력과 실제 예약 여력',
      body:'치료 준비·정리 시간을 포함해 원장, 보조 인력, 베드가 동시에 감당할 예약 수를 시간대별로 적으세요. 채용할 직종의 면허·업무범위를 확인하고 임금·근로시간·휴일, 사회보험 적용과 대체 인력 비용을 반영하세요.',
      source:{label:'고용노동부 · 표준근로계약서와 주요 근로조건',url:'https://www.moel.go.kr/mainpop2.do'},
    },
    {
      stage:'첫 진료 전', title:'사업자등록과 요양기관 신고',
      body:'개설신고 및 사업자등록의 구비서류를 준비하고, 건강보험심사평가원에서 요양기관 기호 확정과 인력·시설·장비 신고 현황을 확인하세요. 청구 인증, 급여비 수령 계좌와 첫 청구 담당자까지 정하세요.',
      source:{label:'심평원 · 요양기관 개설 및 현황신고 절차',url:'https://www.hira.or.kr/ebooksc/2025/12/BZ202512232703963.pdf#page=533'},
    },
    {
      stage:'첫 진료 전', title:'감염관리와 의료폐기물 회수',
      body:'치료실에서 손을 씻는 곳, 청결 물품 보관, 사용한 침·주사침의 손상성 폐기물 전용용기, 수거 지점까지의 경로를 확인하세요. 폐기물 종류별 용기·보관 조건과 위탁 수거 주기·비용을 업체와 확인하세요.',
      source:{label:'질병관리청 · 의료폐기물 관리',url:'https://www.kdca.go.kr/bbs/kdca/34/228137/download.do#page=103'},
    },
    {
      stage:'첫 진료 전', title:'의무기록·예약 정보 보호',
      body:'전자차트, 예약·문자 발송 위탁, 진료기록 보관·백업 절차를 점검하세요. 직원별 최소 접근권한과 퇴사 시 회수 절차를 정하고, 대기실에서 화면·상담 내용이 노출되는지도 확인하세요.',
      source:{label:'개인정보보호위원회·보건복지부 · 의료기관 개인정보보호 가이드라인',url:'https://www.privacy.go.kr/front/bbs/bbsView.do?bbsNo=BBSMSTR_000000000049&bbscttNo=11740'},
    },
    {
      stage:'첫 진료 전', title:'비급여 가격표와 안내',
      body:'실제 운영할 비급여 항목의 명칭·단위·비용을 정하고, 접수 현장과 운영하는 홈페이지에서 환자가 확인할 수 있도록 고지 방법을 점검하세요. 청구 담당자와 고지·수납 금액을 대조하세요.',
      source:{label:'국가법령정보센터 · 의료법 제45조',url:'https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1028279785'},
    },
    {
      stage:'첫 진료 전', title:'역 주변 간판·온라인 의료광고',
      body:'임대인·건물 관리규정과 구청 옥외광고 절차를 확인하세요. 개원 전 제작하는 간판·홈페이지·플랫폼의 치료효과 표현과 후기, 매체별 사전심의 대상 여부를 확인한 뒤 집행하세요.',
      source:{label:'국가법령정보센터 · 의료법 제56조',url:'https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029123585'},
    },
    {
      stage:'첫 진료 전', title:'응급 이송·사고 대응',
      body:'후보 건물의 구급차 정차점에서 진료실까지 들것 이동을 확인하세요. 인근 응급실의 위치와 연락 수단, 응급 시 직원별 신고·안내 역할, 배상책임 보험·공제의 보장 범위를 개원 전에 점검하세요.',
      source:{label:'중앙응급의료센터 · 응급실 찾기',url:'https://www.e-gen.or.kr/egen/search_emergency_room.do'},
    },
  ];
}

const number = new Intl.NumberFormat('ko-KR');
function quantity(value, unit) {
  return Number.isFinite(value) ? number.format(value) + unit : '자료 없음';
}

function rankText(row) {
  if (row?.rank == null || row.score == null) return '산정 보류';
  return rankLabel(row) + ' · ' + scoreLabel(row) + '점';
}

function rankHoldReason(rank, site) {
  const missing = (rank?.components || []).filter(part =>
    part.points === null && (part.included ?? !(rank.maxScore === 80 && part.id === 'housing')));
  const reasons = missing.map(part => part.id === 'traffic' && site.anchorType === 'bus'
    ? '버스 정류장 후보로 철도 승하차 지표 적용 대상 밖'
    : part.label + ' (' + part.raw + ')');
  return '순위 보류 · ' + (reasons.join(' / ') || '산출 자료 미확인') + '.';
}

export function buildSiteDecision({site, practice, radius, rank, otherRanks = [], advice, dates = {}}) {
  const korean = practice === 'korean';
  const directKey = korean ? 'korean' : 'musculoskeletal';
  const directName = korean ? '한의원' : '정형·통증 신고 의원';
  const adjacentName = korean ? '정형·통증 신고 의원' : '한의원';
  const ring = site.rings?.[radius] || {};
  const currentRadius = radiusLabel(radius);
  const region = site.region || {};
  const localOffice = localOffices[String(region.code).slice(0,5)] || filing;
  const selectedRank = rank?.siteId === site.id ? rank : null;
  const comparison = otherRanks.filter(row=>row.siteId===site.id).map(row=>radiusLabel(row.radius)+'에서 '+rankText(row)).join(', ');
  const busInStationView = site.anchorType === 'bus' && selectedRank?.basis === 'station';
  const directCount = quantity(ring[directKey], '곳');
  const adjacentCount = quantity(ring[korean ? 'musculoskeletal' : 'korean'], '곳');
  const directCounts = guideRadii.map(r => radiusLabel(r)+' 안 '+quantity(site.rings?.[r]?.[directKey], '곳'));
  const localPractice = advice?.profiles?.[practice] || '출구와 단지 정문에서 후보 호실까지 왕복해 실제 통행을 비교하세요.';
  const housing = site.housing?.[radius];
  const observed = (site.listedFacilities || site.nearby || []).filter(row =>
    !row.closedOn && (row.exactMeters ?? row.meters) <= radius && (korean ? row.kind === 'koreanClinic' :
      row.kind === 'clinic' && (row.orthopedics || row.pain)));
  // Visits use the distance-sorted directory, including later verified facilities.
  const competitors = observed.slice(0,2).map(row => row.name + ' (' + quantity(row.meters,'m') + ')').join(', ');
  const competitorVisit = competitors
    ? competitors + '에서 주력 진료와 평일 마지막 접수·토요일 운영을 확인하세요.'
    : '1.5km 지도와 현장을 대조해 후보 호실에서 접근할 수 있는 주변 기관을 확인하세요.';
  const innerCount = site.rings?.[500]?.[directKey];
  const firstOuter = guideRadii.find(r => r>500 && site.rings?.[r]?.[directKey]>0);
  let nextVisit = '같은 시간대에 후보 호실 두 곳을 걸어 왕복 시간과 실제 임대 견적을 같은 양식으로 비교하세요.';
  if (site.anchorType==='bus') {
    nextVisit = '정류장과 가까운 아파트 정문에서 후보 상가 입구까지 각각 걸어 보세요. 평일 퇴근 시간과 토요일에 어느 쪽에서 더 많이 오는지 같은 시간 동안 세어 보세요.';
  } else if (selectedRank?.score == null) {
    nextVisit = '순위가 보류된 항목의 원자료부터 확인하고 현장 관찰과 구분해 기록하세요.';
  } else if (innerCount === 0 && firstOuter) {
    nextVisit = '500m 안 등록 ' + directName + '은 0곳이고 '+radiusLabel(firstOuter)+' 안에는 ' + quantity(site.rings[firstOuter][directKey],'곳') +
      '이 있습니다. 가까운 바깥 기관까지 직접 걸어 철도·큰길을 건너야 하는지 기록하세요.';
  } else if (advice?.checks?.length) {
    nextVisit = advice.checks[0];
  }
  const coverageNote = ({
    70:' 전체 후보 통합 순위는 같은 진료 유형 공급 45점, 인접 유형 공급 15점, 등록 업소 10점을 더합니다. 배후 아파트와 역 승하차는 참고 항목입니다.',
    80:' 역세권 참고 순위는 의료기관·등록 업소·역 승하차를 합친 80점 기준입니다.',
    100:' 역세권 비교는 의료기관·등록 업소·배후 아파트·역 승하차를 합친 100점 기준입니다.',
  })[selectedRank?.maxScore] || '';
  const provisionalNote = selectedRank?.maxScore !== 70 && selectedRank?.lowerBoundScore != null
    ? ' 아파트 세대와 역 승하차 확인분을 포함한 잠정 합계는 ' + selectedRank.lowerBoundScore + ' / 100점입니다.' : '';
  return {
    headline:advice?.headline || site.name + ' 후보 호실 점검',
    verdict:busInStationView ? site.name + '은 버스 정류장 생활권입니다. 전체 후보 통합에서 500m·1km·1.5km 순위를 볼 수 있습니다.' :
      site.name + '의 ' + currentRadius + ' 답사 순위는 ' + rankText(selectedRank) + '입니다. ' +
      (comparison ? '다른 반경은 '+comparison+'입니다.' : '') + coverageNote,
    priorities:[
      {title:site.anchorType==='bus'?'정류장에서 진료층까지':'출구에서 진료층까지',body:localPractice},
      {title:'직접·인접 경쟁 확인',body:currentRadius + ' 안 ' + directName + ' ' + directCount +
        ', ' + adjacentName + ' ' + adjacentCount + '. ' + competitorVisit},
      {title:'주변 아파트와 상권',body:site.name + ' 반경 ' + currentRadius + ' 아파트 ' + housingText(housing) +
        ', 등록 업소 ' + quantity(ring.shops,'곳') + '. ' + housingCoverage(housing)},
      {title:site.anchorType==='bus'?'정류장 주변 보행':'역세권 유동',body:trafficVolume(site.traffic) + '. ' + (site.anchorType==='bus'
        ? '정류장에서 생활상가로 향하는 보행을 출퇴근과 토요일에 각각 확인하세요.'
        : '출구별 승강기 위치와 횡단 대기를 기록하고, 역에서 나온 보행자가 후보 건물 앞을 실제로 지나는지 확인하세요.')},
    ],
    scoreRows:selectedRank?.components || [],
    clinicChanges:selectedRank?.clinicChanges,
    scoreNote:selectedRank?.score == null ? rankHoldReason(selectedRank,site) +
      (selectedRank?.medicalAndShops != null ? ' 의료기관·등록 업소 소계는 ' + selectedRank.medicalAndShops + ' / 70점입니다.' : '') + provisionalNote :
      '직접 비교 대상인 ' + directName + '은 '+directCounts.join(', ') +
        '입니다.' + coverageNote + provisionalNote + ' 호실 월세·보행시간은 현장에서 확인하세요.',
    decisions:[
      {title:'첫 답사에서 검증',body:nextVisit},
      {title:'호실 협의로 진행할 조건',body:'단지 정문 또는 정류장에서 진료층까지 왕복 접근을 확인하고, 보수적으로 계산한 하루 필요 방문 수가 베드와 인력의 처리 가능 범위 안에 드는 매물을 비교하세요.'},
      {title:'계약을 보류할 조건',body:(advice?.risk || '실제 진입면과 재방문 동선을 확인해야 합니다.') +
        ' 건물 용도·공사 동의·실제 총비용이 미확인이면 계약금을 지급하기 전에 확인하세요.'},
    ],
    checks:preparationChecks(korean),
    localOffice,
    sourceDate:'의료기관 ' + (dates.hira || '기준일 미상') + ' · 상가 ' + (dates.shops || '기준일 미상') + ' · 아파트 ' + (housing?.asOf || '기준일 미상') +
      (site.traffic?.lines?.length ? ' · 역 승하차 ' + site.traffic.period : ''),
  };
}

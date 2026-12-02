import {distanceMeters} from '../walking.js';
import {guideRadii} from '../opening-guide/radii.js';
import {rankOpeningEvidence} from '../opening-guide/ranking.js';

export function visitDirectory(clinics) {
  const offices = new Map(clinics.facilities.map(row=>[row.id,{...row}]));
  const asOf = clinics.licensing.source.asOf;
  for (const event of clinics.events) {
    const id = event.matchedId || event.id;
    const snapshot = offices.get(id);
    if (!event.coordinate && !snapshot?.coordinate) continue;
    offices.set(id,{...snapshot,...event, id, coordinate:event.coordinate || snapshot.coordinate,
      supplemental:{dateKind:'permit',sourceLabel:clinics.licensing.source.label},
    });
  }
  return [...offices.values()].map(row=>({...row,openingReportAsOf:asOf}));
}

export function evaluateCatchments(transit, clinics, trade, housing) {
  return transit.stations.map(station => {
    const coordinate = [station.lng, station.lat];
    const nearby = clinics.facilities.map(row => ({...row, meters:distanceMeters(coordinate,row.coordinate)}))
      .filter(row => row.meters <= Math.max(...guideRadii)).sort((a,b) => a.meters-b.meters || a.name.localeCompare(b.name,'ko'));
    const site = {...station, name:station.name.replace(/역$/, '')+'역', coordinate, nearby, rings:{},
      housing:housing.sites[station.id], staffing:{asOf:clinics.source.asOf,sourceUrl:clinics.source.url}};
    for (const radius of guideRadii) {
      const local = nearby.filter(row => row.meters<=radius);
      const korean = local.filter(row => row.kind==='koreanClinic');
      const known = korean.filter(row => Number.isInteger(row.staff) && row.staff>=0);
      site.staffing[radius] = {korean:{facilities:korean.length,known:known.length,
        practitioners:known.reduce((total,row) => total+row.staff,0)}};
      site.rings[radius] = {korean:korean.length,musculoskeletal:local.filter(row=>row.kind==='clinic').length,
        departmentUnknown:clinics.coverage.unknownClinicDepartments, shops:trade.sites[site.id]?.[radius]?.shops ?? null};
    }
    return site;
  });
}

export function localRanking(sites, practice, radius) {
  const local = rankOpeningEvidence(sites.filter(site=>site.id!=='jinyeong'),practice,radius);
  const [ktx] = rankOpeningEvidence(sites.filter(site=>site.id==='jinyeong'),practice,radius);
  return [...local, {...ktx,rank:null,comparison:true}];
}

export const visitNotes = {
  gayadae:{
    area:'삼계 · 신명초 생활권',
    view:'“김해신명초에서 역으로 한 번, 가까운 단지 정문에서 후보 호실로 한 번 걸어 보겠습니다. 두 길이 만나는 상가라면 등하교가 끝난 시간에도 주민이 오가는지 볼 가치가 있습니다.”',
    steps:['신명초 주변 통학로에서 보호자가 기다리는 곳과 차량이 서는 곳을 표시하세요.','퇴근 시간에 같은 구간을 다시 걸어 저녁 진료 후 귀가할 때의 횡단보도·조명·승강기를 확인하세요.'],
    question:'같은 전용면적으로 역 앞과 단지 쪽 호실을 각각 볼 수 있을까요? 보호자 하차와 토요일 주차 조건도 알려 주세요.'
  },
  jangsin:{
    area:'삼계 · 가야대 인접 비교',
    view:'“가야대역과 생활권이 겹치는 만큼 두 역의 세대수를 더하지 않겠습니다. 같은 예산으로 단지 정문까지 덜 걷고, 통증 환자가 차에서 내리기 편한 호실을 고르겠습니다.”',
    steps:['가야대 쪽으로 이어지는 길과 반대편 단지 쪽 길에서 보행자가 상가로 들어가는 횟수를 같은 시간 동안 세세요.','가까운 한의원 두 곳의 평일 마지막 접수와 주차 지원을 후보 호실 조건과 나란히 놓으세요.'],
    question:'가야대역 쪽 매물과 장신대역 쪽 매물을 같은 층·전용면적·관리비 조건으로 비교할 수 있을까요?'
  },
  yeonji:{
    area:'연지공원 · 주거 접근',
    view:'“공원에 사람이 많이 보이는 날보다 평일 저녁의 단지 출입구를 먼저 보겠습니다. 장을 보거나 귀가하는 길에 치료 후 집까지 편하게 돌아갈 수 있는지가 더 중요합니다.”',
    steps:['공원 방향과 지도에 표시된 아파트 방향에서 각각 15분씩 상가 입구 통행을 관찰하세요.','후보 호실에서 주거지로 되돌아가며 횡단 대기와 경사, 주차장에서 치료실까지의 문턱을 기록하세요.'],
    question:'공원 방향과 주거지 방향에서 각각 한 곳을 볼 수 있을까요? 저녁·토요일에도 승강기와 주차장을 쓸 수 있나요?'
  },
  suro:{
    area:'외동 · 왕릉 주변',
    view:'“관광객이 지나가는 길과 주민이 병원을 찾는 길을 따로 보겠습니다. 가까운 의료기관이 많은 구간에서는 비슷한 호실의 월 고정비와 야간 접근성이 답사 순서를 바꿀 수 있습니다.”',
    steps:['왕릉 방면과 외동 생활상가 방면에서 평일 점심·퇴근 시간대 통과와 건물 진입을 나눠 세세요.','의료기관이 모인 건물 두 곳의 접수 종료시간, 주차 대기와 간판 노출을 비교하세요.'],
    question:'평일 저녁에 볼 수 있는 상가가 있나요? 임대료 외에 간판·주차·관리비가 얼마인지 서면으로 받을 수 있을까요?'
  },
  jinyeong:{
    area:'경전선 · KTX 별도 비교',
    view:'“열차에서 내린 사람이 차로 바로 떠나면 역 승하차가 반복 내원으로 이어지기 어렵습니다. 역 앞 한 호실을 보기 전에 주민이 평소 진료를 받으러 다니는 방향부터 묻겠습니다.”',
    steps:['현 진영역 승하차 광장에서 버스·택시·승용차로 갈아타는 흐름과 걸어서 동네로 나가는 흐름을 구분하세요.','진영읍 주거지와 현 역사 사이를 차량으로 이동해 드롭오프·주차 시간을 재세요. 옛 역사 주변 상가는 별도 후보로 기록하세요.'],
    question:'이 매물을 주로 지나는 사람이 열차 이용객인가요, 인근 주민인가요? 읍내 주거지 쪽 매물도 같은 조건으로 비교할 수 있을까요?'
  },
};

import {housingText} from './candidate-housing.js';
import {rankLabel} from './ranking.js';

const opinions = {
  gwanggyo:'나는 역 앞과 주거단지 정문 앞을 한 쌍으로 보겠어요. 단지에서 돌아오는 길에 자연스럽게 들를 수 있고 저녁에도 출입이 편한 호실이라면, 역에서 조금 더 걸어도 다시 볼 가치가 있어요.',
  'gwanggyo-jungang':'업무시설 점심시간에 본 유동만으로 월세를 정하진 않겠어요. 퇴근 후에도 단지에서 오는 사람이 같은 입구를 쓰는지 보고, 두 시간대가 겹치는 호실을 남기겠어요.',
  sanghyeon:'나는 역 사거리의 큰 간판보다 단지에서 건너야 할 신호를 먼저 세겠어요. 치료 후 돌아갈 때 횡단을 하나 줄여 주는 같은 쪽 상가라면 다시 볼 이유가 있어요.',
  seongbok:'대형 상업시설을 이용하는 사람이 후보 건물 문 앞까지 나오는지가 관건이에요. 쇼핑시설 영업이 끝난 뒤에도 주거지에서 올 수 있는 출입구를 확인하겠어요.',
  'suji-gu-office':'선택할 병의원이 많은 곳에서는 큰 유동 숫자만으로 더 비싼 임대료를 감수하기 어려워요. 가까운 경쟁 기관과 비교해 주차 후 치료층까지 걸리는 시간이 짧은 호실을 남기겠어요.',
  dongcheon:'나는 역 바로 옆과 단지 방향 상가를 걸어서 비교하겠어요. 지도에서 비어 보이는 구간이 주민이 지나는 길인지, 큰길이나 담장 때문에 돌아가는 구간인지에 따라 평가가 달라져요.',
  migeum:'환승객이 많은 미금에서는 개찰구 밖으로 나온 사람부터 봐야 해요. 단지 귀갓길과 만나는 출입구가 저녁에도 쓰이고 추가 월세를 감당할 때 역 앞 호실을 남기겠어요.',
  jeongja:'업무지와 주거지에서 오는 길을 각각 걸어보겠어요. 두 길이 같은 건물 입구에서 만나고 토요일에도 주차와 승강기를 쓸 수 있다면 재방문할 이유가 있어요.',
  pangyo:'점심때 붐비는 호실이라도 저녁 진료가 끝났을 때 출입문이 닫히면 통증 외래에는 불편해요. 직원 출입구에서 오는 길과 토요일 단지 쪽에서 오는 길을 따로 보겠어요.',
  cheonggyesan:'주말 등산 시간의 유동을 평일 환자 수로 옮겨 잡으면 임대료를 높게 볼 수 있어요. 평일 저녁에 인근 주민이 장보고 돌아가며 지나는 건물인지 다시 보겠어요.',
  'yangjae-forest':'공원이나 행사 쪽 유동을 본 날에는 평일 같은 시간에 한 번 더 오겠어요. 직장과 주거지에서 이 상가로 이어지는 보행이 평소에도 있어야 높은 고정비를 설명할 수 있어요.',
  yangjae:'환승역에서는 출구 하나를 바꾸는 것만으로 걸어가는 건물이 달라져요. 같은 면적의 두 상가를 정해 횡단 대기와 건물 입구의 저녁 통행을 비교하겠어요.',
  gangnam:'강남역 상권 전체의 매출이 커도 새로 열 호실의 월세는 매달 고정돼요. 그 층의 실제 임대 견적을 하루 필요 방문 수로 바꿔 베드와 진료시간 안에서 감당되는지부터 보겠어요.',
  sinnonhyeon:'저녁에 붐비는 거리에서 진료층 입구를 처음 온 사람도 찾을 수 있는지 보겠어요. 외부 간판 설치와 퇴근 시간대 승강기 대기가 불리하면 같은 블록의 다른 면을 비교하겠어요.',
  nonhyeon:'큰길에서 한 블록 들어간 상가라면 줄어드는 월세와 늘어나는 보행 부담을 같이 보겠어요. 보도 경사나 문턱 때문에 돌아가야 한다면 가까운 직선거리의 장점이 줄어요.',
  sinsa:'목적을 갖고 방문하는 상권이라도 반복 치료는 귀가 동선이 편해야 해요. 출구에서 간판이 보이는지, 진료 뒤 차량 호출이나 하차가 가능한 쪽인지 함께 확인하겠어요.',
  daejang:'대장동에서는 정류장에서 한 번, 단지 정문에서 한 번 걸어보겠어요. 등하교 시간이 지난 뒤에도 주민이 같은 상가를 지나야 저녁 재진을 기대할 근거가 생겨요.',
  ori:'차도 건너편의 큰 단지가 지도에서는 가깝게 보여요. 나는 그 단지 정문에서 빈 호실까지 직접 건넌 뒤, 같은 쪽 보도에 있는 상가와 왕복 시간을 비교하겠어요.',
  sunae:'역 연결 상가와 단지 앞 상가에서 같은 15분 동안 건물에 들어가는 사람을 세겠어요. 단지 상가가 저녁에도 쓰이고 관리비 차이가 크다면 그쪽을 한 번 더 보겠어요.',
  seohyeon:'역에서 상업시설을 지나 지상으로 나왔을 때 후보 건물이 어느 쪽에 보이는지 확인하겠어요. 쇼핑 동선에서 벗어난 뒤에도 보행이 이어지는 상가가 반복 외래에 더 흥미로워요.',
  imae:'환승 인원보다 집에서 어느 역 출입구를 쓰는지가 중요해요. 같은 단지에서 후보 두 곳으로 걸어서, 횡단과 계단을 적게 거치는 쪽의 임대조건을 먼저 받겠어요.',
  jukjeon:'죽전에서는 백화점으로 들어가는 사람과 동네 상가 문 앞을 지나는 사람을 따로 보겠어요. 역 가까이에 한의원이 적어도 주민의 귀갓길이 후보 입구를 비켜가면 높은 순위만으로 계약할 이유는 약해져요.',
  seongnam:'성남역에서는 GTX와 경강선 환승이 실제로 어느 출구의 지상 보행으로 이어지는지 보겠어요. 인접 단지에서 후보 건물로 오는 길이 더 편하다면 그 주거 동선에 무게를 두겠어요.',
};

export function tourNeighbors(ranks, siteId) {
  const ordered = ranks.filter(row=>row.rank!=null);
  const i = ordered.findIndex(row=>row.siteId===siteId);
  return {first:ordered[0], previous:i>0 ? ordered[i-1] : null, next:i>=0 ? ordered[i+1] : null};
}

export function companionBrief(site, radius, practice, row, alternate, rankedSites) {
  const ring=site.rings[radius], staff=site.staffing?.[radius]?.korean;
  const subject=practice==='korean' ? '한의원' : '정형·통증 신고 의원';
  const count=practice==='korean' ? ring.korean : ring.musculoskeletal;
  const area=radius===1000 ? '1km' : '500m';
  const supply=Number.isInteger(count) ? subject+' '+count.toLocaleString('ko-KR')+'곳이 집계됐어요.' : subject+' 수는 확인이 필요해요.';
  const people=staff && Number.isInteger(staff.practitioners) && staff.known===staff.facilities
    ? ' 이 반경의 한의원에 신고된 한의사는 '+staff.practitioners.toLocaleString('ko-KR')+'명이에요.' : '';
  const compared=Number.isInteger(rankedSites) ? '비교 가능한 '+rankedSites+'곳 중 ' : '';
  const busInStationView=site.anchorType==='bus' && row?.basis==='station';
  let rankSummary='이곳은 순위 보류예요. 점수표에서 적용 범위를 먼저 보세요.';
  if(busInStationView) rankSummary='정류장 생활권의 순위를 보려면 전체 후보 통합을 선택하세요.';
  else if(row?.rank!=null) rankSummary=area+' 기준 '+compared+rankLabel(row)+'예요.';
  const qualifications=[];
  if(row?.maxScore===70) qualifications.push('전체 후보 통합 순위는 의료기관 공급과 등록 업소를 더한 70점 기준이에요. 배후 아파트와 철도 이용량은 현장에서 동선을 볼 때 함께 참고해요.');
  if(row?.maxScore===80 && !busInStationView) qualifications.push('배후 아파트 세대수는 80점 순위에서 제외했어요.');
  if(alternate && !busInStationView) qualifications.push('반경을 '+(radius===500?'1km':'500m')+'로 바꾸면 '+rankLabel(alternate)+'입니다.');
  return {
    opening:'지금 볼 곳은 '+site.name+'입니다. '+rankSummary+' '+area+' 안에 '+supply+people,
    qualifications:qualifications.join(' '),
    housing:housingText(site.housing?.[radius]),
    opinion:opinions[site.id] || '단지에서 후보 상가까지 걸은 시간과 호실 견적을 확인한 뒤 다시 판단하겠어요.',
  };
}
